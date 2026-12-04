// The model profile and per-worker overrides (D-15 B2, B3) behind `/api/admin/profile` and
// `/api/admin/workers/{id}/settings`. The routes only parse and answer; this decides. See docs/SERVER.md#the-model-profile.
//
// shortcut: a save that changes a model does not yet ask the worker to load it (B7 `worker:config`). Overrides and
// `does` are stored and served; routing reads them from ENC-API-083 (B6).
import {
	PROFILE_JOBS,
	effectiveProfile,
	normalizeModelProfile,
	normalizeOverrides,
	overrideField,
	rejectedField,
	type JobType,
	type ModelOverrides,
	type ModelProfile,
	type ProfileUsage,
	type ProfileView,
	type WorkerSettings
} from '../../contract';
import type { SettingsRepository } from '../state/settings-repository';
import type { WorkerSession } from './registry';
import { storedSettings, workerDoes, type SavedHello, type SavedModels, type SavedWorkers } from './saved-workers';
import { unreportedAlign, unreportedStems } from './model-offers';

export interface ModelSettingsDeps {
	settings: Pick<SettingsRepository, 'getProfile' | 'setProfile'>;
	savedWorkers: Pick<SavedWorkers, 'all' | 'get' | 'settings' | 'setSettings'>;
	workers: { get(id: string): WorkerSession | null; list(): WorkerSession[] };
}

/** A refusal: `field` is the path the admin sent that could not be saved. */
export interface Refusal {
	status: 400 | 404 | 422;
	code: 'bad_request' | 'not_found' | 'model_missing';
	field?: string;
}

const JOB_TYPES: readonly JobType[] = ['fetch', 'stems', 'align'];
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Every override field path, `stems.model` first: the keys of A-09's `usage`. */
function fieldPaths(profile: ModelProfile): string[] {
	return PROFILE_JOBS.flatMap((job) => Object.keys(profile[job]).map((field) => `${job}.${field}`));
}

export function profileView(d: ModelSettingsDeps): ProfileView {
	const profile = d.settings.getProfile();
	const rows = d.savedWorkers.all();
	const overrides = rows.map((row) => normalizeOverrides(storedSettings(row.settings).overrides, profile));
	const usage: Record<string, ProfileUsage> = {};
	for (const path of fieldPaths(profile)) {
		const [job, field] = path.split('.') as [keyof ModelOverrides, string];
		const changed = overrides.filter((o) => o[job] && field in o[job]).length;
		usage[path] = { using: rows.length - changed, of: rows.length, changed };
	}
	return { profile, usage };
}

/** `PUT /api/admin/profile`: a partial patch. Every field must land as sent, and a changed stems pick must be one a
 *  connected worker reported. Nothing is saved on a refusal. */
export function putProfile(d: ModelSettingsDeps, patch: unknown): { profile: ModelProfile } | Refusal {
	if (!isObject(patch)) return { status: 400, code: 'bad_request' };
	const current = d.settings.getProfile();
	const merged: Record<string, unknown> = { ...current, ...patch };
	for (const group of [...PROFILE_JOBS, 'quality'] as const) {
		if (group in patch && !isObject(patch[group])) return { status: 400, code: 'bad_request', field: group };
		merged[group] = { ...current[group], ...(patch[group] as object | undefined) };
	}
	const next = normalizeModelProfile(merged, current);
	const rejected = rejectedField(patch, next);
	if (rejected) return { status: 400, code: 'bad_request', field: rejected };
	const live = d.workers.list();
	const missing =
		unreportedStems(
			current.stems,
			next.stems,
			live.map((w) => w.capabilities)
		) ?? unreportedAlign(current.align, next.align, live.map(catalogueIds));
	if (missing) return { status: 422, code: 'model_missing', field: missing };
	return { profile: d.settings.setProfile(next) };
}

/** A live worker's aligner and speech-to-text ids; none until its catalogue lands. */
function catalogueIds(w: WorkerSession): SavedModels {
	return { aligners: w.catalogue?.aligners.map((m) => m.id) ?? [], asr: w.catalogue?.asr.map((m) => m.id) ?? [] };
}

/** What a saved worker's catalogue listed: live when it is connected, its last saved one when not. */
function modelsOf(d: ModelSettingsDeps, workerId: string, lastHello: string): SavedModels {
	const live = d.workers.get(workerId);
	if (live) return catalogueIds(live);
	try {
		return (JSON.parse(lastHello) as SavedHello).models ?? { aligners: [], asr: [] };
	} catch {
		return { aligners: [], asr: [] };
	}
}

/** What a saved worker reported: live when it is connected, its last hello when not. */
function capabilitiesOf(d: ModelSettingsDeps, workerId: string, lastHello: string): string[] {
	const live = d.workers.get(workerId);
	if (live) return live.capabilities;
	try {
		return (JSON.parse(lastHello) as SavedHello).capabilities ?? [];
	} catch {
		return [];
	}
}

export function workerSettings(d: ModelSettingsDeps, workerId: string): WorkerSettings | null {
	const row = d.savedWorkers.get(workerId);
	if (!row) return null;
	const profile = d.settings.getProfile();
	const { overrides: stored, off } = storedSettings(row.settings);
	const overrides = normalizeOverrides(stored, profile);
	return {
		effective: effectiveProfile(profile, overrides),
		overrides,
		does: workerDoes(capabilitiesOf(d, workerId, row.lastHello), off),
		catalogue: d.workers.get(workerId)?.catalogue ?? null
	};
}

/**
 * `PUT /api/admin/workers/{id}/settings` `{ stems?, align?, fetch?, does? }`: a partial patch over its overrides. A
 * field set to the profile's value stops being an override. A changed stems pick must be one THIS worker reported.
 */
export function putWorkerSettings(d: ModelSettingsDeps, workerId: string, patch: unknown): WorkerSettings | Refusal {
	const row = d.savedWorkers.get(workerId);
	if (!row) return { status: 404, code: 'not_found' };
	if (!isObject(patch)) return { status: 400, code: 'bad_request' };
	const stray = Object.keys(patch).find((k) => k !== 'does' && !PROFILE_JOBS.includes(k as never));
	if (stray) return { status: 400, code: 'bad_request', field: stray };
	const { does, ...sent } = patch;
	for (const [group, value] of Object.entries(sent))
		if (!isObject(value)) return { status: 400, code: 'bad_request', field: group };

	const profile = d.settings.getProfile();
	const stored = storedSettings(row.settings);
	const before = effectiveProfile(profile, normalizeOverrides(stored.overrides, profile));
	const raw = Object.fromEntries(
		PROFILE_JOBS.map((job) => [job, { ...stored.overrides[job], ...(sent[job] as object | undefined) }])
	);
	const after = effectiveProfile(profile, raw as ModelOverrides);
	const rejected = rejectedField(sent, after);
	if (rejected) return { status: 400, code: 'bad_request', field: rejected };
	const missing =
		unreportedStems(before.stems, after.stems, [capabilitiesOf(d, workerId, row.lastHello)]) ??
		unreportedAlign(before.align, after.align, [modelsOf(d, workerId, row.lastHello)]);
	if (missing) return { status: 422, code: 'model_missing', field: missing };

	let off = stored.off;
	if (does !== undefined) {
		if (!isObject(does)) return { status: 400, code: 'bad_request', field: 'does' };
		for (const [type, on] of Object.entries(does)) {
			if (!JOB_TYPES.includes(type as JobType) || typeof on !== 'boolean')
				return { status: 400, code: 'bad_request', field: `does.${type}` };
			off = on ? off.filter((t) => t !== type) : [...new Set([...off, type as JobType])];
		}
	}
	d.savedWorkers.setSettings(workerId, { overrides: normalizeOverrides(raw, profile), off });
	return workerSettings(d, workerId)!;
}

/** `DELETE …/settings/{jobType}.{field}`: Reset, so the worker runs the profile's value for that field again. */
export function resetWorkerField(d: ModelSettingsDeps, workerId: string, key: string): WorkerSettings | Refusal {
	const row = d.savedWorkers.get(workerId);
	if (!row) return { status: 404, code: 'not_found' };
	const target = overrideField(key);
	if (!target) return { status: 400, code: 'bad_request', field: key };
	const stored = storedSettings(row.settings);
	const group = { ...stored.overrides[target.job] } as Record<string, unknown>;
	delete group[target.field];
	const overrides: ModelOverrides = { ...stored.overrides, [target.job]: group };
	d.savedWorkers.setSettings(workerId, {
		overrides: normalizeOverrides(overrides, d.settings.getProfile()),
		off: stored.off
	});
	return workerSettings(d, workerId)!;
}

export const isRefusal = (r: object): r is Refusal => 'code' in r && 'status' in r;
