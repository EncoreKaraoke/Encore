// The model profile (03 D-15 B2, D-31): what every worker does unless its own overrides change it. It replaces the
// `global_settings` model columns and `room_settings.max_quality_rank`. Seeded from DEFAULT_MODEL_PROFILE, never
// copied from the old columns (DL-BLD-37). See docs/SERVER.md#the-model-profile.

import {
	DEFAULT_ENGINE,
	DEFAULT_MODEL,
	isLiveSelectable,
	isValidSeparator,
	type SeparatorEngineId
} from '../lyrics/separators';
import { DEFAULT_ASR_MODEL, isValidAsrModel, type AsrModelId, type SyncModeId } from '../lyrics/lyrics-engines';
import { DEFAULT_FETCHER, isValidFetcher, type FetcherId } from '../process/fetchers';
import { ASR_COMPUTE_TYPES } from './events';

export type ProfileJob = 'stems' | 'align' | 'fetch';
export type QualityPreset = 'faster' | 'balanced' | 'better' | 'custom';

export interface ModelProfile {
	stems: {
		engine: SeparatorEngineId;
		model: string;
		upgradeEngine: SeparatorEngineId;
		upgradeModel: string;
		/** Re-split with the upgrade model after the first pass, when a worker is free. */
		autoUpgrade: boolean;
		/** Jobs at once; 0 = the worker's own pick at boot. */
		concurrency: number;
	};
	align: {
		/** Word-by-word (forced alignment) or the source's own line timings. */
		mode: 'word' | 'line';
		aligner: string;
		asrModel: AsrModelId;
		/** whisper's compute type, or `auto` = the worker's own pick at boot. */
		asrCompute: string;
	};
	fetch: { source: FetcherId; concurrency: number };
	quality: Record<ProfileJob, QualityPreset>;
	/** The highest `qualityRank` any room may ask for (D-31); `null` = no limit. */
	maxQualityRank: number | null;
	preferGpuForStems: boolean;
	cpuFallbackAfterSec: number;
}

/** A worker's overrides: any field of any group, nothing else. */
export type ModelOverrides = {
	[G in ProfileJob]?: Partial<ModelProfile[G]>;
};

/** `PUT /api/admin/profile`'s body: any field, a group's fields one by one. */
export type ProfilePatch = ModelOverrides & {
	quality?: Partial<ModelProfile['quality']>;
} & Partial<Pick<ModelProfile, 'maxQualityRank' | 'preferGpuForStems' | 'cpuFallbackAfterSec'>>;

export const DEFAULT_MODEL_PROFILE: ModelProfile = {
	stems: {
		engine: DEFAULT_ENGINE,
		model: DEFAULT_MODEL,
		// Mel-Band Kim after htdemucs (#6015): 17.44 dB against 14.80, MIT weights, half roformer's time. On by
		// default; it gives a live pick its slot (`Dispatcher.#yieldUpgrades`), and the admin can switch it off.
		upgradeEngine: 'melband',
		upgradeModel: 'melband-kim-vocal-2',
		autoUpgrade: true,
		concurrency: 0
	},
	align: { mode: 'word', aligner: 'HUBERT_ASR_LARGE', asrModel: DEFAULT_ASR_MODEL, asrCompute: 'auto' },
	fetch: { source: DEFAULT_FETCHER, concurrency: 0 },
	quality: { stems: 'balanced', align: 'balanced', fetch: 'balanced' },
	maxQualityRank: null,
	preferGpuForStems: true,
	cpuFallbackAfterSec: 60
};

export const PROFILE_JOBS: readonly ProfileJob[] = ['stems', 'align', 'fetch'];
const QUALITY: readonly QualityPreset[] = ['faster', 'balanced', 'better', 'custom'];
/** A-09's stepper: 1-10 min. */
const MIN_CPU_FALLBACK_SEC = 60;
const MAX_CPU_FALLBACK_SEC = 600;
const MAX_CONCURRENCY = 16;

const bool = (v: unknown, base: boolean) => (typeof v === 'boolean' ? v : base);
const count = (v: unknown, base: number) =>
	Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_CONCURRENCY ? (v as number) : base;
const id = (v: unknown, base: string) => (typeof v === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(v) ? v : base);
const obj = (v: unknown): Record<string, unknown> =>
	v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** Untrusted input over `base`, per field: an invalid field keeps its current value. Each engine+model is one pair,
 *  as in the old global settings: a model is legal only against its own engine. */
export function normalizeModelProfile(input: unknown, base: ModelProfile = DEFAULT_MODEL_PROFILE): ModelProfile {
	const i = obj(input);
	const s = obj(i.stems);
	const a = obj(i.align);
	const f = obj(i.fetch);
	const q = obj(i.quality);
	const engine = typeof s.engine === 'string' ? s.engine : base.stems.engine;
	const model = typeof s.model === 'string' ? s.model : base.stems.model;
	const live = isLiveSelectable(engine, model)
		? { engine: engine as SeparatorEngineId, model }
		: { engine: base.stems.engine, model: base.stems.model };
	const upEngine = typeof s.upgradeEngine === 'string' ? s.upgradeEngine : base.stems.upgradeEngine;
	const upModel = typeof s.upgradeModel === 'string' ? s.upgradeModel : base.stems.upgradeModel;
	const upgrade = isValidSeparator(upEngine, upModel)
		? { upgradeEngine: upEngine as SeparatorEngineId, upgradeModel: upModel }
		: { upgradeEngine: base.stems.upgradeEngine, upgradeModel: base.stems.upgradeModel };
	const rank = i.maxQualityRank;
	return {
		stems: {
			...live,
			...upgrade,
			autoUpgrade: bool(s.autoUpgrade, base.stems.autoUpgrade),
			concurrency: count(s.concurrency, base.stems.concurrency)
		},
		align: {
			mode: a.mode === 'word' || a.mode === 'line' ? a.mode : base.align.mode,
			aligner: id(a.aligner, base.align.aligner),
			asrModel: typeof a.asrModel === 'string' && isValidAsrModel(a.asrModel) ? a.asrModel : base.align.asrModel,
			asrCompute:
				a.asrCompute === 'auto' || (ASR_COMPUTE_TYPES as readonly unknown[]).includes(a.asrCompute)
					? (a.asrCompute as string)
					: base.align.asrCompute
		},
		fetch: {
			// `local` is never a profile source: it names a song already on the box, not a downloader.
			source:
				typeof f.source === 'string' && isValidFetcher(f.source) && f.source !== 'local'
					? (f.source as FetcherId)
					: base.fetch.source,
			concurrency: count(f.concurrency, base.fetch.concurrency)
		},
		quality: Object.fromEntries(
			PROFILE_JOBS.map((j) => [j, QUALITY.includes(q[j] as QualityPreset) ? q[j] : base.quality[j]])
		) as ModelProfile['quality'],
		// The one field that ignores `base` on a bad value: `null` is "no limit", so an explicit null, 0 or garbage clears
		// it. Falling back would leave a cap that cannot be removed. Only an absent field keeps the current one.
		maxQualityRank:
			rank === undefined
				? base.maxQualityRank
				: typeof rank === 'number' && Number.isFinite(rank) && rank > 0
					? Math.round(rank)
					: null,
		preferGpuForStems: bool(i.preferGpuForStems, base.preferGpuForStems),
		cpuFallbackAfterSec:
			Number.isInteger(i.cpuFallbackAfterSec) &&
			(i.cpuFallbackAfterSec as number) >= MIN_CPU_FALLBACK_SEC &&
			(i.cpuFallbackAfterSec as number) <= MAX_CPU_FALLBACK_SEC
				? (i.cpuFallbackAfterSec as number)
				: base.cpuFallbackAfterSec
	};
}

/** The profile with a worker's overrides on top: what that worker uses. */
export function effectiveProfile(profile: ModelProfile, overrides: ModelOverrides): ModelProfile {
	return normalizeModelProfile(
		{
			...profile,
			stems: { ...profile.stems, ...overrides.stems },
			align: { ...profile.align, ...overrides.align },
			fetch: { ...profile.fetch, ...overrides.fetch }
		},
		profile
	);
}

/** Each stems engine field and the model field it is the engine of. */
const MODEL_OF_ENGINE: Record<string, string> = { engine: 'model', upgradeEngine: 'upgradeModel' };

/**
 * The overrides as stored: every field that was set and is valid. A pick equal to the profile's value is still the worker's
 * own, so it stays when the profile moves; only Reset (`DELETE …/settings/{key}`) goes back to following it.
 */
export function normalizeOverrides(input: unknown, profile: ModelProfile): ModelOverrides {
	const raw = obj(input);
	const effective = effectiveProfile(profile, {
		stems: obj(raw.stems) as Partial<ModelProfile['stems']>,
		align: obj(raw.align) as Partial<ModelProfile['align']>,
		fetch: obj(raw.fetch) as Partial<ModelProfile['fetch']>
	});
	const out: ModelOverrides = {};
	for (const job of PROFILE_JOBS) {
		const sent = obj(raw[job]);
		const kept = Object.fromEntries(
			Object.keys(effective[job])
				// As sent only: an invalid value falls back to the profile's, and that is not a pick.
				.filter((k) => k in sent && (effective[job] as Record<string, unknown>)[k] === sent[k])
				// An engine is half of its model's pick: without the model (its Reset) it is no pick of its own.
				.filter((k) => !(k in MODEL_OF_ENGINE) || MODEL_OF_ENGINE[k]! in sent)
				.map((k) => [k, (effective[job] as Record<string, unknown>)[k]])
		);
		if (Object.keys(kept).length) (out as Record<string, unknown>)[job] = kept;
	}
	return out;
}

/**
 * The first field of an untrusted patch that `result` did not take as sent, as `stems.model` or `maxQualityRank`,
 * or null when every field landed. An unknown field counts, so a route can refuse a typo rather than drop it.
 */
export function rejectedField(sent: unknown, result: unknown, path = ''): string | null {
	const into = obj(result);
	for (const [key, value] of Object.entries(obj(sent))) {
		const at = path ? `${path}.${key}` : key;
		if (!(key in into)) return at;
		if (value && typeof value === 'object' && !Array.isArray(value)) {
			const inner = rejectedField(value, into[key], at);
			if (inner) return inner;
		} else if (value !== into[key]) return at;
	}
	return null;
}

/** `{jobType}.{field}` (`DELETE …/settings/stems.model`): the one override field it names, or null. */
export function overrideField(key: string): { job: ProfileJob; field: string } | null {
	const [job, field, ...rest] = key.split('.');
	if (rest.length || !field || !PROFILE_JOBS.includes(job as ProfileJob)) return null;
	return field in DEFAULT_MODEL_PROFILE[job as ProfileJob] ? { job: job as ProfileJob, field } : null;
}

/** An engine set with its model is one choice: picking a stem model saves both, and resetting the model resets both. */
const ENGINE_OF: Record<string, string> = { engine: 'model', upgradeEngine: 'upgradeModel' };

/** Every override field set, as `{jobType}.{field}`: the count A-07 shows as `differs`. */
export function overrideCount(overrides: ModelOverrides): number {
	return PROFILE_JOBS.reduce((n, job) => {
		const set = overrides[job] ?? {};
		return n + Object.keys(set).filter((k) => !(ENGINE_OF[k] && ENGINE_OF[k] in set)).length;
	}, 0);
}

/** What a job is sent and routed by, read from the profile: the separation pairs, the fetcher and the aligning
 *  settings, in the field names dispatch and the job parameters use. */
export interface ProcessSettings {
	defaultEngine: SeparatorEngineId;
	defaultModel: string;
	enqueueUpgrade: boolean;
	upgradeEngine: SeparatorEngineId;
	upgradeModel: string;
	defaultFetcher: FetcherId;
	asrModel: AsrModelId;
	syncMode: SyncModeId;
	/** The English alignment bundle a `job:assign` names (D-15 B5). */
	aligner: string;
}

export function processSettingsOf(profile: ModelProfile): ProcessSettings {
	return {
		defaultEngine: profile.stems.engine,
		defaultModel: profile.stems.model,
		enqueueUpgrade: profile.stems.autoUpgrade,
		upgradeEngine: profile.stems.upgradeEngine,
		upgradeModel: profile.stems.upgradeModel,
		defaultFetcher: profile.fetch.source,
		asrModel: profile.align.asrModel,
		syncMode: profile.align.mode === 'word' ? 'forced' : 'lines',
		aligner: profile.align.aligner
	};
}
