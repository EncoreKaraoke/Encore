// The model profile and per-worker overrides (D-15 B2, B3) behind `/api/admin/profile` and
// `/api/admin/workers/{id}/settings`. The routes only parse and answer; this decides. See docs/SERVER.md#the-model-profile.
//
// A save that changes a connected worker's jobs at once, aligner or speech-to-text model asks it first (B7
// `worker:config`), and is not saved when it refuses. Overrides and `does` are stored and served; routing reads them
// from ENC-API-083 (B6).
import {
	PROFILE_JOBS,
	effectiveProfile,
	type GlobalSettings,
	normalizeModelProfile,
	normalizeOverrides,
	overrideField,
	rejectedField,
	type JobType,
	type ModelOverrides,
	type ModelProfile,
	type ProfileUsage,
	type ProfileView,
	type WorkerConfig,
	type WorkerSettings
} from '../../contract';
import type { SettingsRepository } from '../state/settings-repository';
import type { WorkerSession } from './registry';
import { dispatchSettings } from './dispatch';
import { storedSettings, workerDoes, type SavedHello, type SavedModels } from './saved-workers';
import type { SavedWorkers } from './saved-workers-repository';
import { unreportedAlign, unreportedStems } from './model-offers';
import { perApp } from '../per-app';
import { CONFIG_TIMEOUT_MS, MODEL_LOAD_TIMEOUT_MS, type ConfigAnswer } from './worker-hub';

export interface ModelSettingsDeps {
	settings: Pick<SettingsRepository, 'getProfile' | 'setProfile'>;
	savedWorkers: Pick<SavedWorkers, 'all' | 'get' | 'settings' | 'setSettings'>;
	workers: { get(id: string): WorkerSession | null; list(): WorkerSession[] };
	/** `WorkerHub.configure`. Absent, nothing is asked first (a test of the storage alone). */
	configure?: (workerId: string, change: WorkerConfig, timeoutMs: number) => Promise<ConfigAnswer>;
}

/** The deps off the app the routes hold; a `workerHub` makes each save ask its workers first. */
export function depsOf(app: {
	settings: ModelSettingsDeps['settings'];
	savedWorkers: ModelSettingsDeps['savedWorkers'];
	workers: ModelSettingsDeps['workers'];
	workerHub?: { configure: NonNullable<ModelSettingsDeps['configure']> };
}): ModelSettingsDeps {
	const hub = app.workerHub;
	return {
		settings: app.settings,
		savedWorkers: app.savedWorkers,
		workers: app.workers,
		...(hub ? { configure: (workerId, change, timeoutMs) => hub.configure(workerId, change, timeoutMs) } : {})
	};
}

/** A refusal: `field` is the path the admin sent that could not be saved; `error` the worker's own line, and
 *  `workerId` which worker said it, when a worker refused. */
export interface Refusal {
	status: 400 | 404 | 422 | 503;
	code: 'bad_request' | 'not_found' | 'model_missing' | 'offline_worker';
	field?: string;
	error?: string;
	workerId?: string;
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

/** One worker's own settings as stored, against `profile`. */
function overridesOf(row: { settings: string }, profile: ModelProfile): ModelOverrides {
	return normalizeOverrides(storedSettings(row.settings).overrides, profile);
}

/** The live settings a worker's effective profile sets on it, sent after its hello (`WorkerHub` `configFor`): its jobs
 *  at once, or none for its own boot pick. */
export function liveConfigFor(
	d: Pick<ModelSettingsDeps, 'settings' | 'savedWorkers'>,
	workerId: string
): WorkerConfig | null {
	const profile = d.settings.getProfile();
	const row = d.savedWorkers.get(workerId);
	const concurrency = effectiveProfile(profile, row ? overridesOf(row, profile) : {}).stems.concurrency;
	return concurrency > 0 ? { concurrency } : null;
}

/** What `worker:config` a move from `before` to `after` asks of a worker, or null: its jobs at once, and a model to
 *  load only where its catalogue lists it (a worker that does not run it is not asked). */
function changeFor(before: ModelProfile, after: ModelProfile, models: SavedModels): WorkerConfig | null {
	const change: WorkerConfig = {};
	if (before.stems.concurrency !== after.stems.concurrency) change.concurrency = after.stems.concurrency;
	if (before.align.aligner !== after.align.aligner && models.aligners.includes(after.align.aligner))
		change.aligner = after.align.aligner;
	if (before.align.asrModel !== after.align.asrModel && models.asr.includes(after.align.asrModel))
		change.asrModel = after.align.asrModel;
	return Object.keys(change).length ? change : null;
}

interface Ask {
	workerId: string;
	before: ModelProfile;
	change: WorkerConfig;
}

/**
 * Ask each connected worker its change at once and wait for every answer (B7). Any refusal refuses the save, and the
 * workers that already took a new jobs-at-once count are put back. A model load is #1947 AC 3's `422 model_missing`
 * with the worker's line; any other refusal is `422 bad_request` naming `stems.concurrency`.
 */
async function confirm(d: ModelSettingsDeps, asks: Ask[]): Promise<Refusal | null> {
	if (!d.configure || !asks.length) return null;
	const configure = d.configure;
	const answers = await Promise.all(
		asks.map(({ workerId, change }) =>
			configure(workerId, change, change.aligner || change.asrModel ? MODEL_LOAD_TIMEOUT_MS : CONFIG_TIMEOUT_MS)
		)
	);
	const failed = answers.findIndex((a) => !a.ok);
	if (failed < 0) return null;
	// Waited for, so a worker left on the refused count is named in the log rather than silent until its next hello.
	const putBack = asks.filter((ask, i) => answers[i]?.ok && ask.change.concurrency !== undefined);
	const backs = await Promise.all(
		putBack.map((ask) => configure(ask.workerId, { concurrency: ask.before.stems.concurrency }, CONFIG_TIMEOUT_MS))
	);
	backs.forEach((back, i) => {
		if (!back.ok)
			console.warn(
				`[settings] worker ${putBack[i]!.workerId} did not go back to ${putBack[i]!.before.stems.concurrency} ` +
					`jobs at once after a refused save: ${back.error ?? 'no answer'}`
			);
	});
	const { workerId, change } = asks[failed]!;
	// Gone between the read and the ask: nothing was applied there, so it is the worker's absence, not a refusal.
	if (answers[failed]!.offline) return { status: 503, code: 'offline_worker', workerId };
	const model = change.aligner ? 'align.aligner' : change.asrModel ? 'align.asrModel' : null;
	return {
		status: 422,
		code: model ? 'model_missing' : 'bad_request',
		field: model ?? 'stems.concurrency',
		error: answers[failed]!.error ?? 'the worker refused it',
		workerId
	};
}

/** Saves in flight: one chain for the profile and one per worker. Each save reads, asks its workers (up to a model
 *  load's two minutes) and writes after the save before it on the same chain, so a slow save never writes back values
 *  from before a quicker one (#4783). A profile save and a worker save don't share a chain, so a save on one worker
 *  never waits on another's model load. Per app, by its settings: `depsOf` builds a fresh `d` on every call. */
const chains = perApp('model-settings.saving', () => new Map<string, Promise<unknown>>());
function inTurn<T>(d: ModelSettingsDeps, key: string, save: () => Promise<T>): Promise<T> {
	const saving = chains(d.settings);
	const run = (saving.get(key) ?? Promise.resolve()).then(save);
	const tail = run.catch(() => undefined);
	saving.set(key, tail);
	void tail.then(() => {
		if (saving.get(key) === tail) saving.delete(key);
	});
	return run;
}

/** `PUT /api/admin/profile`: a partial patch. Every field must land as sent, a changed model must be one a
 *  connected worker reported, and every connected worker it changes must take it. Nothing is saved on a refusal. */
export const putProfile = (d: ModelSettingsDeps, patch: unknown): Promise<{ profile: ModelProfile } | Refusal> =>
	inTurn(d, 'profile', () => saveProfile(d, patch));

async function saveProfile(d: ModelSettingsDeps, patch: unknown): Promise<{ profile: ModelProfile } | Refusal> {
	const next = await checkProfile(d, patch);
	return isRefusal(next) ? next : { profile: d.settings.setProfile(next) };
}

/** `PUT /api/admin/rules` (A-16): a profile patch checked as `putProfile` checks it, then it and the box limits saved
 *  in one transaction (#5458). Nothing is saved on a refusal or a failing write. */
export const putRules = (
	d: ModelSettingsDeps,
	store: Pick<SettingsRepository, 'saveRules'>,
	patch: { profile?: unknown; global?: Partial<GlobalSettings> }
): Promise<{ ok: true } | Refusal> =>
	inTurn(d, 'profile', async () => {
		const next = patch.profile === undefined ? null : await checkProfile(d, patch.profile);
		if (next && isRefusal(next)) return next;
		store.saveRules(next, patch.global ?? null);
		return { ok: true };
	});

/** The profile `patch` makes, once every field landed and every connected worker it changes took it. */
async function checkProfile(d: ModelSettingsDeps, patch: unknown): Promise<ModelProfile | Refusal> {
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

	const asks = live.flatMap((w): Ask[] => {
		const row = d.savedWorkers.get(w.workerId);
		const own = row ? overridesOf(row, current) : {};
		const before = effectiveProfile(current, own);
		const change = changeFor(before, effectiveProfile(next, own), catalogueIds(w));
		return change ? [{ workerId: w.workerId, before, change }] : [];
	});
	return (await confirm(d, asks)) ?? next;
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
		does: workerDoes(capabilitiesOf(d, workerId, row.lastHello), off, dispatchSettings({ profile })),
		catalogue: d.workers.get(workerId)?.catalogue ?? null
	};
}

/** Ask a connected worker to take its move from `before` to `after` (B7); an offline one takes it after its hello. */
function confirmOne(d: ModelSettingsDeps, workerId: string, before: ModelProfile, after: ModelProfile) {
	const live = d.workers.get(workerId);
	const change = live ? changeFor(before, after, catalogueIds(live)) : null;
	return confirm(d, change ? [{ workerId, before, change }] : []);
}

/**
 * `PUT /api/admin/workers/{id}/settings` `{ stems?, align?, fetch?, does? }`: a partial patch over its overrides. A
 * field set to the profile's value is still the worker's own; only Reset drops it. A changed model must be one THIS worker reported, and a
 * connected worker must take the change.
 */
export const putWorkerSettings = (d: ModelSettingsDeps, workerId: string, patch: unknown) =>
	inTurn(d, `worker:${workerId}`, () => saveWorkerSettings(d, workerId, patch));

async function saveWorkerSettings(
	d: ModelSettingsDeps,
	workerId: string,
	patch: unknown
): Promise<WorkerSettings | Refusal> {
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
	const refused = await confirmOne(d, workerId, before, after);
	if (refused) return refused;
	d.savedWorkers.setSettings(workerId, { overrides: normalizeOverrides(raw, profile), off });
	return workerSettings(d, workerId)!;
}

/** `DELETE …/settings/{jobType}.{field}`: Reset, so the worker runs the profile's value for that field again. */
export const resetWorkerField = (d: ModelSettingsDeps, workerId: string, key: string) =>
	inTurn(d, `worker:${workerId}`, () => resetField(d, workerId, key));

async function resetField(d: ModelSettingsDeps, workerId: string, key: string): Promise<WorkerSettings | Refusal> {
	const row = d.savedWorkers.get(workerId);
	if (!row) return { status: 404, code: 'not_found' };
	const target = overrideField(key);
	if (!target) return { status: 400, code: 'bad_request', field: key };
	const profile = d.settings.getProfile();
	const stored = storedSettings(row.settings);
	const group = { ...stored.overrides[target.job] } as Record<string, unknown>;
	delete group[target.field];
	const overrides = normalizeOverrides({ ...stored.overrides, [target.job]: group }, profile);
	const refused = await confirmOne(
		d,
		workerId,
		effectiveProfile(profile, normalizeOverrides(stored.overrides, profile)),
		effectiveProfile(profile, overrides)
	);
	if (refused) return refused;
	d.savedWorkers.setSettings(workerId, { overrides, off: stored.off });
	return workerSettings(d, workerId)!;
}

export const isRefusal = (r: object): r is Refusal => 'code' in r && 'status' in r;

/** Refusal `detail`: the field, and the worker's line and id when a worker refused. */
export function refusalDetail(r: Refusal): Record<string, string> | undefined {
	const detail = {
		...(r.field ? { field: r.field } : {}),
		...(r.error ? { error: r.error } : {}),
		...(r.workerId ? { workerId: r.workerId } : {})
	};
	return Object.keys(detail).length ? detail : undefined;
}
