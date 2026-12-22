// ENC-API-081 (D-15 B2, B3; D-31): the model profile and per-worker overrides, through the real hub hello and the admin
// handlers. Load confirmation (B7) and the align/speech-to-text catalogue checks (B4) are ENC-API-082's.
import { test, expect, afterEach, spyOn } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { SavedWorkers } from '$lib/server/jobs/saved-workers-repository';
import { WorkerHub } from '$lib/server/jobs/worker-hub';
import { liveConfigFor } from '$lib/server/jobs/model-settings';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import type { DB } from '$lib/server/db/index';
import { GET as getProfile, PUT as putProfile } from '$routes/api/admin/profile/+server';
import { GET as getSettings, PUT as putSettings } from '$routes/api/admin/workers/[id]/settings/+server';
import { DELETE as reset } from '$routes/api/admin/workers/[id]/settings/[key]/+server';
import { GET as list } from '$routes/api/admin/workers/+server';
import {
	DEFAULT_MODEL_PROFILE,
	type ApiError,
	type AsrModelId,
	type ApiOk,
	type ModelProfile,
	type ProfileView,
	type ServerEvent,
	type Worker,
	type WorkerCommand,
	type WorkerMessage,
	type WorkerSettings
} from '$lib/contract';
import { routeEvent } from '../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const KEY = 'correct-horse-battery-staple-profile';
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

/** One boot of the box over `db`: a fresh registry and hub, as after a restart. */
function boot(db: DB = migratedDb()) {
	const workers = new WorkerRegistry();
	const savedWorkers = new SavedWorkers(db);
	const attempts = new AttemptLedger(db);
	const jobs = new JobRepository(db, attempts);
	const settings = new SettingsRepository(db);
	// Every `worker:config` sent, and how each worker answers it (B7): ok by default; a string is its refusal
	// line; null never answers.
	type Config = Extract<WorkerCommand, { type: 'worker:config' }>;
	const configs: { workerId: string; cmd: Config }[] = [];
	const answers = new Map<string, (cmd: Config) => string | null | true>();
	const hub: WorkerHub = new WorkerHub({
		jobs,
		attempts,
		registry: workers,
		savedWorkers,
		mediaById: new Map(),
		toWorker: (workerId, cmd) => {
			if (cmd.type !== 'worker:config') return;
			configs.push({ workerId, cmd });
			// Not `?? true`, which would turn "never answers" (null) into an ok.
			const reply = answers.get(workerId);
			const answer = reply ? reply(cmd) : true;
			if (answer === null) return;
			queueMicrotask(() =>
				hub.handle({
					type: 'worker:config-ack',
					workerId,
					configId: cmd.configId,
					ok: answer === true,
					...(answer === true ? {} : { error: answer })
				})
			);
		},
		broadcast: () => {},
		now: () => T0,
		queueEntries: () => [],
		configFor: (workerId) => liveConfigFor({ settings, savedWorkers }, workerId)
	});
	const published: ServerEvent[] = [];
	const app = {
		db,
		workers,
		savedWorkers,
		jobs,
		settings,
		activeRoomId: 'room-1',
		publish: (e: ServerEvent) => void published.push(e),
		hostKey: new HostKey(new KeySessions(db), KEY),
		workerHub: hub,
		now: () => T0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const admin = jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) });
	return { db, app, hub, admin, published, configs, answers };
}

function jar(initial: Record<string, string> = {}) {
	const values = new Map(Object.entries(initial));
	return { get: (n: string) => values.get(n), set: (n: string, v: string) => void values.set(n, v) };
}

function event(cookies: ReturnType<typeof jar>, params: Record<string, string> = {}, body?: unknown, method = 'GET') {
	const request = new Request(new URL('/x', ORIGIN), {
		method,
		headers: { host: '192.168.1.20:3000', 'content-type': 'application/json' },
		body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
	});
	return routeEvent({ request, url: new URL('/x', ORIGIN), cookies, params, route: { id: '/x' } }) as never;
}

const hello = (workerId: string, capabilities: string[]): WorkerMessage =>
	({ type: 'worker:hello', workerId, capabilities, concurrency: 1, version: '1' }) as WorkerMessage;

async function ok<T>(res: Response): Promise<T> {
	expect(res.status).toBe(200);
	const body = (await res.json()) as ApiOk<T>;
	expect(body.ok).toBe(true);
	return body.data;
}

async function refused(res: Response, status: number): Promise<ApiError> {
	expect(res.status).toBe(status);
	return (await res.json()) as ApiError;
}

const ROFORMER = { engine: 'roformer', model: 'bs-roformer-1297' } as const;

/** A `worker:catalogue` frame (D-15 B4) listing these aligner and speech-to-text ids. */
const catalogue = (
	workerId: string,
	capabilities: string[],
	{ aligners = [] as string[], asr = [] as string[] } = {}
): WorkerMessage => {
	const info = (id: string, rank: number) => ({ id, label: id, downloaded: rank === 1, rank });
	return {
		type: 'worker:catalogue',
		workerId,
		capabilities,
		separators: [],
		stems: [info('htdemucs', 10)],
		aligners: aligners.map((id, i) => info(id, i + 1)),
		asr: asr.map((id, i) => info(id, i + 1))
	};
};

test('GET /api/admin/profile answers the seeded defaults and how many saved workers use each field', async () => {
	const { hub, admin } = boot();
	hub.handle(hello('w1', ['stems', 'align']));
	hub.handle(hello('w2', ['stems', 'stems:roformer', 'align']));
	const view = await ok<ProfileView>(await getProfile(event(admin)));
	expect(view.profile).toEqual(DEFAULT_MODEL_PROFILE);
	expect(view.usage['stems.model']).toEqual({ using: 2, of: 2, changed: 0 });
	await ok(await putSettings(event(admin, { id: 'w2' }, { stems: ROFORMER }, 'PUT')));
	const after = await ok<ProfileView>(await getProfile(event(admin)));
	expect(after.usage['stems.model']).toEqual({ using: 1, of: 2, changed: 1 });
	expect(after.usage['align.asrModel']).toEqual({ using: 2, of: 2, changed: 0 });
});

test('PUT /api/admin/profile saves a partial patch, keeps every other field, and tells the phones', async () => {
	const { app, hub, admin, published } = boot();
	hub.handle(hello('w1', ['stems', 'stems:roformer', 'align']));
	const { profile } = await ok<{ profile: ModelProfile }>(
		await putProfile(event(admin, {}, { stems: ROFORMER, maxQualityRank: 20, align: { mode: 'line' } }, 'PUT'))
	);
	expect(profile.stems).toMatchObject(ROFORMER);
	expect(profile.stems.upgradeModel).toBe(DEFAULT_MODEL_PROFILE.stems.upgradeModel);
	expect(profile.maxQualityRank).toBe(20);
	expect(profile.align).toEqual({ ...DEFAULT_MODEL_PROFILE.align, mode: 'line' });
	expect(app.settings.getProfile()).toEqual(profile);
	const changed = published.find((e) => e.type === 'settings:changed');
	expect(changed && 'settings' in changed ? changed.settings.profile : null).toEqual(profile);
	// An explicit null clears the ceiling.
	await ok(await putProfile(event(admin, {}, { maxQualityRank: null }, 'PUT')));
	expect(app.settings.getProfile().maxQualityRank).toBeNull();
});

test('a stems model no connected worker reported is refused 422 model_missing, and nothing is saved', async () => {
	const { app, hub, admin } = boot();
	// No worker at all: nothing was reported.
	const none = await refused(await putProfile(event(admin, {}, { stems: ROFORMER }, 'PUT')), 422);
	expect(none).toEqual({ ok: false, code: 'model_missing', retryable: false, detail: { field: 'stems.model' } });
	// A demucs-only worker did not report roformer.
	hub.handle(hello('w1', ['stems', 'align']));
	await refused(await putProfile(event(admin, {}, { stems: ROFORMER }, 'PUT')), 422);
	// The upgrade pair is checked the same way: a zoo model routes on its own token, which no worker reported; a demucs
	// model routes on the `stems` capability w1 did.
	const zoo = { upgradeEngine: 'audiosep', upgradeModel: 'roformer-model-bs-roformer-viperx-1297' };
	const upgrade = await refused(await putProfile(event(admin, {}, { stems: zoo }, 'PUT')), 422);
	expect(upgrade.detail).toEqual({ field: 'stems.upgradeModel' });
	await ok(
		await putProfile(event(admin, {}, { stems: { upgradeEngine: 'demucs', upgradeModel: 'htdemucs_ft' } }, 'PUT'))
	);
	expect(app.settings.getProfile().stems.engine).toBe(DEFAULT_MODEL_PROFILE.stems.engine);
	// The worker that runs it joins: the same save lands.
	hub.handle(hello('w2', ['stems:roformer']));
	await ok(await putProfile(event(admin, {}, { stems: ROFORMER }, 'PUT')));
	expect(app.settings.getProfile().stems).toMatchObject(ROFORMER);
});

test('an unchanged stems pick is never refused, so a worker leaving does not lock the rest of the form', async () => {
	const { admin } = boot();
	// No worker online; the default pick is resent with an unrelated change.
	const { profile } = await ok<{ profile: ModelProfile }>(
		await putProfile(event(admin, {}, { stems: { ...DEFAULT_MODEL_PROFILE.stems }, cpuFallbackAfterSec: 120 }, 'PUT'))
	);
	expect(profile.cpuFallbackAfterSec).toBe(120);
});

test('a field that cannot be saved as sent is a 400 naming it, and a bad body is a 400', async () => {
	const { app, admin } = boot();
	for (const [body, field] of [
		[{ align: { asrModel: '../../etc/passwd' } }, 'align.asrModel'],
		[{ fetch: { source: 'local' } }, 'fetch.source'],
		[{ cpuFallbackAfterSec: 5 }, 'cpuFallbackAfterSec'],
		[{ stems: { model: 'bs-roformer-1297' } }, 'stems.model'], // not a demucs model
		[{ nope: 1 }, 'nope'],
		[{ stems: 'demucs' }, 'stems']
	] as const) {
		const res = await refused(await putProfile(event(admin, {}, body, 'PUT')), 400);
		expect(res.detail, JSON.stringify(body)).toEqual({ field });
	}
	for (const raw of ['not-json', 'null', '[1]']) await refused(await putProfile(event(admin, {}, raw, 'PUT')), 400);
	expect(app.settings.getProfile()).toEqual(DEFAULT_MODEL_PROFILE);
});

test('a worker override changes only that worker, and Reset returns the field to the profile value', async () => {
	const { app, hub, admin } = boot();
	hub.handle(hello('w1', ['stems', 'stems:roformer', 'align']));
	hub.handle(catalogue('w1', ['stems', 'stems:roformer', 'align'], { asr: ['base', 'small'] }));
	hub.handle(hello('w2', ['stems', 'align']));
	const set = await ok<WorkerSettings>(
		await putSettings(event(admin, { id: 'w1' }, { stems: ROFORMER, align: { asrModel: 'small' } }, 'PUT'))
	);
	expect(set.overrides).toEqual({ stems: ROFORMER, align: { asrModel: 'small' } });
	expect(set.effective.stems).toMatchObject(ROFORMER);
	expect(set.effective.align.asrModel).toBe('small');
	expect(app.settings.getProfile()).toEqual(DEFAULT_MODEL_PROFILE);
	const other = await ok<WorkerSettings>(await getSettings(event(admin, { id: 'w2' })));
	expect(other.overrides).toEqual({});
	// A-07's `differs` counts the fields, the stem engine with its model once (one row, one Reset).
	const rows = await ok<Worker[]>(await list(event(admin)));
	expect(rows.find((w) => w.id === 'w1')?.differs).toBe(2);

	const back = await ok<WorkerSettings>(
		await reset(event(admin, { id: 'w1', key: 'align.asrModel' }, undefined, 'DELETE'))
	);
	expect(back.overrides).toEqual({ stems: ROFORMER });
	expect(back.effective.align.asrModel).toBe(DEFAULT_MODEL_PROFILE.align.asrModel);
	// The profile moves: a Reset field follows it, an override does not.
	app.settings.setProfile({ align: { asrModel: 'medium' } });
	const later = await ok<WorkerSettings>(await getSettings(event(admin, { id: 'w1' })));
	expect(later.effective.align.asrModel).toBe('medium');
	expect(later.effective.stems).toMatchObject(ROFORMER);
});

test('a pick equal to the profile value is kept, so it stays when the profile moves; only Reset follows it', async () => {
	const { app, hub, admin } = boot();
	hub.handle(hello('w1', ['stems', 'align']));
	const base = DEFAULT_MODEL_PROFILE.align.asrModel;
	const view = await ok<WorkerSettings>(
		await putSettings(event(admin, { id: 'w1' }, { align: { asrModel: base } }, 'PUT'))
	);
	expect(view.overrides).toEqual({ align: { asrModel: base } });
	app.settings.setProfile({ align: { asrModel: 'large-v3' } });
	const later = await ok<WorkerSettings>(await getSettings(event(admin, { id: 'w1' })));
	expect(later.effective.align.asrModel).toBe(base);
	// Another field's save keeps the pin too (each PUT rewrites the stored overrides).
	await ok<WorkerSettings>(await putSettings(event(admin, { id: 'w1' }, { align: { mode: 'line' } }, 'PUT')));
	const kept = await ok<WorkerSettings>(await getSettings(event(admin, { id: 'w1' })));
	expect(kept.overrides.align).toMatchObject({ asrModel: base, mode: 'line' });
	const back = await ok<WorkerSettings>(
		await reset(event(admin, { id: 'w1', key: 'align.asrModel' }, undefined, 'DELETE'))
	);
	expect(back.effective.align.asrModel).toBe('large-v3');
});

test('Reset of a stem model or the upgrade model drops its engine too, so nothing is left counted', async () => {
	const { hub, admin } = boot();
	hub.handle(hello('w1', ['stems', 'align']));
	const { engine, upgradeEngine, upgradeModel } = DEFAULT_MODEL_PROFILE.stems;
	const set = await ok<WorkerSettings>(
		await putSettings(
			event(admin, { id: 'w1' }, { stems: { engine, model: 'htdemucs_6s', upgradeEngine, upgradeModel } }, 'PUT')
		)
	);
	expect(set.overrides.stems).toEqual({ engine, model: 'htdemucs_6s', upgradeEngine, upgradeModel });
	await ok<WorkerSettings>(await reset(event(admin, { id: 'w1', key: 'stems.model' }, undefined, 'DELETE')));
	const back = await ok<WorkerSettings>(
		await reset(event(admin, { id: 'w1', key: 'stems.upgradeModel' }, undefined, 'DELETE'))
	);
	expect(back.overrides).toEqual({});
	expect((await ok<Worker[]>(await list(event(admin))))[0]?.differs).toBe(0);
});

test('a stored value that is no longer valid is no pick: it falls back to the profile and follows it', async () => {
	const { app, hub, admin } = boot();
	hub.handle(hello('w1', ['stems', 'align']));
	app.savedWorkers.setSettings('w1', { overrides: { align: { asrModel: 'gone' as AsrModelId } }, off: [] });
	expect((await ok<WorkerSettings>(await getSettings(event(admin, { id: 'w1' })))).overrides).toEqual({});
});

test('a worker override of a stems model THAT worker did not report is refused, even when another worker did', async () => {
	const { hub, admin } = boot();
	hub.handle(hello('w1', ['stems', 'align']));
	hub.handle(hello('w2', ['stems:roformer']));
	const res = await refused(await putSettings(event(admin, { id: 'w1' }, { stems: ROFORMER }, 'PUT')), 422);
	expect(res).toMatchObject({ code: 'model_missing', detail: { field: 'stems.model' } });
	expect((await ok<WorkerSettings>(await getSettings(event(admin, { id: 'w1' })))).overrides).toEqual({});
});

test('an offline worker is judged by its last hello, after a restart too', async () => {
	const db = migratedDb();
	boot(db).hub.handle(hello('w1', ['stems', 'stems:roformer', 'align']));
	const { admin } = boot(db); // a restart: the registry is empty, the saved row stays
	const view = await ok<WorkerSettings>(await putSettings(event(admin, { id: 'w1' }, { stems: ROFORMER }, 'PUT')));
	expect(view.effective.stems).toMatchObject(ROFORMER);
	expect(view.does).toEqual({ fetch: false, stems: true, align: true });
});

test('does turns a job type off for one worker (B3) and back on', async () => {
	const { hub, admin } = boot();
	hub.handle(hello('w1', ['fetch:ytdlp', 'stems', 'align']));
	const off = await ok<WorkerSettings>(
		await putSettings(event(admin, { id: 'w1' }, { does: { align: false } }, 'PUT'))
	);
	expect(off.does).toEqual({ fetch: true, stems: true, align: false });
	expect((await ok<Worker[]>(await list(event(admin))))[0]?.does.align).toBe(false);
	const on = await ok<WorkerSettings>(await putSettings(event(admin, { id: 'w1' }, { does: { align: true } }, 'PUT')));
	expect(on.does.align).toBe(true);
	await refused(await putSettings(event(admin, { id: 'w1' }, { does: { sing: false } }, 'PUT')), 400);
	await refused(await putSettings(event(admin, { id: 'w1' }, { does: { align: 'no' } }, 'PUT')), 400);
});

/** w1 holds every speech-model load until `release()` acks it, after giving a save behind it time to land (it does
 *  on main, unserialized); anything else it takes at once. */
function holdLoads(b: ReturnType<typeof boot>) {
	b.hub.handle(hello('w1', ['fetch:ytdlp', 'stems', 'align']));
	b.hub.handle(catalogue('w1', ['fetch:ytdlp', 'stems', 'align'], { asr: ['base', 'small'] }));
	const held: string[] = [];
	b.answers.set('w1', (cmd) => (cmd.asrModel ? (held.push(cmd.configId), null) : true));
	return {
		held,
		release: async () => {
			await Bun.sleep(30);
			held
				.splice(0)
				.forEach((configId) => b.hub.handle({ type: 'worker:config-ack', workerId: 'w1', configId, ok: true }));
		}
	};
}

test('#4783: a worker save that waits on a model load does not undo a quicker save made meanwhile', async () => {
	const b = boot();
	const { held, release } = holdLoads(b);
	const slow = putSettings(event(b.admin, { id: 'w1' }, { align: { asrModel: 'small' } }, 'PUT'));
	await Bun.sleep(10);
	expect(held).toHaveLength(1);
	const quick = putSettings(event(b.admin, { id: 'w1' }, { does: { fetch: false } }, 'PUT'));
	await release();
	await ok<WorkerSettings>(await slow);
	await ok<WorkerSettings>(await quick);
	const now = await ok<WorkerSettings>(await getSettings(event(b.admin, { id: 'w1' })));
	expect(now.overrides).toEqual({ align: { asrModel: 'small' } });
	expect(now.does.fetch).toBe(false);
});

test('#4783: a Reset that waits on a model load does not undo a quicker save made meanwhile', async () => {
	const b = boot();
	const { held, release } = holdLoads(b);
	b.app.savedWorkers.setSettings('w1', { overrides: { align: { asrModel: 'small' } }, off: [] });
	const slow = reset(event(b.admin, { id: 'w1', key: 'align.asrModel' }, undefined, 'DELETE'));
	await Bun.sleep(10);
	expect(held).toHaveLength(1);
	const quick = putSettings(event(b.admin, { id: 'w1' }, { does: { fetch: false } }, 'PUT'));
	await release();
	await ok<WorkerSettings>(await slow);
	await ok<WorkerSettings>(await quick);
	const now = await ok<WorkerSettings>(await getSettings(event(b.admin, { id: 'w1' })));
	expect(now.overrides).toEqual({});
	expect(now.does.fetch).toBe(false);
});

test('#4783: a profile save that waits on a model load does not undo a quicker profile save made meanwhile', async () => {
	const b = boot();
	const { held, release } = holdLoads(b);
	const slow = putProfile(event(b.admin, {}, { align: { asrModel: 'small' } }, 'PUT'));
	await Bun.sleep(10);
	expect(held).toHaveLength(1);
	const upgrade = !DEFAULT_MODEL_PROFILE.stems.autoUpgrade;
	const quick = putProfile(event(b.admin, {}, { stems: { autoUpgrade: upgrade } }, 'PUT'));
	await release();
	await ok<ProfileView>(await slow);
	await ok<ProfileView>(await quick);
	expect(b.app.settings.getProfile()).toMatchObject({ align: { asrModel: 'small' }, stems: { autoUpgrade: upgrade } });
});

test('worker settings refuse an unknown worker, an unknown field, a quality field and a bad Reset key', async () => {
	const { hub, admin } = boot();
	hub.handle(hello('w1', ['stems', 'align']));
	await refused(await getSettings(event(admin, { id: 'ghost' })), 404);
	await refused(await putSettings(event(admin, { id: 'ghost' }, { stems: {} }, 'PUT')), 404);
	await refused(await reset(event(admin, { id: 'ghost', key: 'stems.model' }, undefined, 'DELETE')), 404);
	for (const body of [{ quality: { stems: 'better' } }, { stems: { nope: 1 } }, { align: 'x' }, 'not-json'])
		await refused(await putSettings(event(admin, { id: 'w1' }, body, 'PUT')), 400);
	for (const key of ['stems', 'quality.stems', 'stems.nope', 'stems.model.x'])
		await refused(await reset(event(admin, { id: 'w1', key }, undefined, 'DELETE')), 400);
});

// ── ENC-API-082 (D-15 B4): the catalogue ─────────────────────────────────────────────────────────────

test('a worker reports its catalogue and it shows in Worker and in its settings, live only', async () => {
	const db = migratedDb();
	const { hub, admin } = boot(db);
	hub.handle(hello('w1', ['stems', 'align']));
	const before = await ok<Worker[]>(await list(event(admin)));
	expect(before[0]?.catalogue).toBeUndefined(); // not reported yet: absent, never an empty "can run nothing"
	const frame = catalogue('w1', ['stems', 'align'], { aligners: ['HUBERT_ASR_LARGE'], asr: ['base', 'small'] });
	hub.handle({
		...frame,
		// Junk entries are dropped, not stored: no id, an unsafe id, a duplicate.
		asr: [...(frame as { asr: unknown[] }).asr, { label: 'x' }, { id: 'a b', rank: 1 }, { id: 'base', rank: 9 }]
	} as WorkerMessage);
	const [row] = await ok<Worker[]>(await list(event(admin)));
	expect(row?.catalogue).toEqual({
		stems: [{ id: 'htdemucs', label: 'htdemucs', downloaded: false, rank: 10 }],
		aligners: [{ id: 'HUBERT_ASR_LARGE', label: 'HUBERT_ASR_LARGE', downloaded: true, rank: 1 }],
		asr: [
			{ id: 'base', label: 'base', downloaded: true, rank: 1 },
			{ id: 'small', label: 'small', downloaded: false, rank: 2 }
		]
	});
	expect((await ok<WorkerSettings>(await getSettings(event(admin, { id: 'w1' })))).catalogue).toEqual(row!.catalogue!);
	// Offline after a restart: the live catalogue is gone, never a stale one presented as current.
	const restarted = boot(db);
	expect((await ok<Worker[]>(await list(event(restarted.admin))))[0]?.catalogue).toBeUndefined();
	expect((await ok<WorkerSettings>(await getSettings(event(restarted.admin, { id: 'w1' })))).catalogue).toBeNull();
});

test('an aligner or speech-to-text model no connected worker reported is refused 422, and nothing is saved', async () => {
	const { app, hub, admin } = boot();
	hub.handle(hello('w1', ['stems', 'align']));
	// Before its catalogue lands nothing is reported.
	const early = await refused(await putProfile(event(admin, {}, { align: { asrModel: 'small' } }, 'PUT')), 422);
	expect(early).toMatchObject({ code: 'model_missing', detail: { field: 'align.asrModel' } });
	hub.handle(catalogue('w1', ['stems', 'align'], { aligners: ['HUBERT_ASR_LARGE'], asr: ['base', 'small'] }));
	const aligner = await refused(
		await putProfile(event(admin, {}, { align: { aligner: 'HUBERT_ASR_XLARGE' } }, 'PUT')),
		422
	);
	expect(aligner.detail).toEqual({ field: 'align.aligner' });
	await refused(await putProfile(event(admin, {}, { align: { asrModel: 'large-v3' } }, 'PUT')), 422);
	expect(app.settings.getProfile().align).toEqual(DEFAULT_MODEL_PROFILE.align);
	// Reported: it lands, and an unchanged pick is never checked.
	await ok(await putProfile(event(admin, {}, { align: { asrModel: 'small' } }, 'PUT')));
	expect(app.settings.getProfile().align.asrModel).toBe('small');
	await ok(await putProfile(event(admin, {}, { align: { ...app.settings.getProfile().align } }, 'PUT')));
});

test('a worker override of an aligner is checked against THAT worker, from its last catalogue when offline', async () => {
	const db = migratedDb();
	const first = boot(db);
	first.hub.handle(hello('w1', ['stems', 'align']));
	first.hub.handle(catalogue('w1', ['stems', 'align'], { aligners: ['HUBERT_ASR_LARGE', 'HUBERT_ASR_XLARGE'] }));
	first.hub.handle(hello('w2', ['stems', 'align']));
	first.hub.handle(catalogue('w2', ['stems', 'align'], { aligners: ['HUBERT_ASR_LARGE'] }));
	const xlarge = { align: { aligner: 'HUBERT_ASR_XLARGE' } };
	await refused(await putSettings(event(first.admin, { id: 'w2' }, xlarge, 'PUT')), 422);
	const { admin } = boot(db); // a restart: both offline
	const view = await ok<WorkerSettings>(await putSettings(event(admin, { id: 'w1' }, xlarge, 'PUT')));
	expect(view.effective.align.aligner).toBe('HUBERT_ASR_XLARGE');
	await refused(await putSettings(event(admin, { id: 'w2' }, xlarge, 'PUT')), 422);
});

// ── ENC-API-082 (D-15 B7): worker:config and its ack ────────────────────────────────────────────────

const ALL = { aligners: ['HUBERT_ASR_LARGE', 'HUBERT_ASR_XLARGE'], asr: ['base', 'small'] };

test('a concurrency change is acked and saved, or refused with the worker line and not saved', async () => {
	const { app, hub, admin, configs, answers } = boot();
	hub.handle(hello('w1', ['stems', 'align']));
	const two = { stems: { concurrency: 2 } };
	const set = await ok<WorkerSettings>(await putSettings(event(admin, { id: 'w1' }, two, 'PUT')));
	expect(configs.map((c) => c.cmd)).toEqual([{ type: 'worker:config', configId: expect.any(String), concurrency: 2 }]);
	expect(set.overrides).toEqual(two);

	answers.set('w1', () => 'no more than 1 job fits in this box’s memory');
	const res = await refused(await putSettings(event(admin, { id: 'w1' }, { stems: { concurrency: 4 } }, 'PUT')), 422);
	expect(res).toEqual({
		ok: false,
		code: 'bad_request',
		retryable: false,
		detail: { field: 'stems.concurrency', error: 'no more than 1 job fits in this box’s memory', workerId: 'w1' }
	});
	const after = await ok<WorkerSettings>(await getSettings(event(admin, { id: 'w1' })));
	expect(after.overrides).toEqual(two); // rolled back: what it had before
	expect(app.settings.getProfile()).toEqual(DEFAULT_MODEL_PROFILE);
});

test('a model that fails to load rolls the change back with the worker line (#1947 AC 3)', async () => {
	const { app, hub, admin, configs, answers } = boot();
	hub.handle(hello('w1', ['stems', 'align']));
	hub.handle(catalogue('w1', ['stems', 'align'], ALL));
	answers.set('w1', (cmd) => (cmd.aligner ? 'OSError: no space left on device' : true));
	const res = await refused(
		await putProfile(event(admin, {}, { align: { aligner: 'HUBERT_ASR_XLARGE' } }, 'PUT')),
		422
	);
	expect(res.code).toBe('model_missing');
	expect(res.detail).toEqual({ field: 'align.aligner', error: 'OSError: no space left on device', workerId: 'w1' });
	expect(app.settings.getProfile().align.aligner).toBe(DEFAULT_MODEL_PROFILE.align.aligner);
	expect(configs.at(-1)?.cmd).toMatchObject({ type: 'worker:config', aligner: 'HUBERT_ASR_XLARGE' });
	// It loads: saved, and the worker was asked first.
	answers.delete('w1');
	await ok(await putProfile(event(admin, {}, { align: { asrModel: 'small' } }, 'PUT')));
	expect(configs.at(-1)?.cmd).toMatchObject({ asrModel: 'small' });
	expect(app.settings.getProfile().align.asrModel).toBe('small');
});

test('#4868: a worker gone between the read and the ask is 503 offline_worker, and nothing is saved', async () => {
	const { hub, admin } = boot();
	hub.handle(hello('w1', ['stems', 'align']));
	const ask = spyOn(hub, 'configure').mockResolvedValue({ ok: false, offline: true, error: 'the worker is offline' });
	try {
		const res = await refused(await putSettings(event(admin, { id: 'w1' }, { stems: { concurrency: 2 } }, 'PUT')), 503);
		expect(res.code).toBe('offline_worker');
	} finally {
		ask.mockRestore();
	}
	const after = await ok<WorkerSettings>(await getSettings(event(admin, { id: 'w1' })));
	expect(after.overrides).toEqual({});
});

test('a profile change asks every connected worker it changes, and one refusal puts the others back', async () => {
	const { app, hub, admin, configs, answers } = boot();
	hub.handle(hello('w1', ['stems', 'align']));
	hub.handle(hello('w2', ['stems', 'align']));
	// w3 keeps its own count, so a profile change does not move it and it is not asked.
	hub.handle(hello('w3', ['stems', 'align']));
	await ok(await putSettings(event(admin, { id: 'w3' }, { stems: { concurrency: 1 } }, 'PUT')));
	configs.length = 0;
	answers.set('w2', (cmd) => (cmd.concurrency === 3 ? 'busy' : true));
	await refused(await putProfile(event(admin, {}, { stems: { concurrency: 3 } }, 'PUT')), 422);
	expect(app.settings.getProfile().stems.concurrency).toBe(0);
	const sent = configs.map((c) => [c.workerId, c.cmd.concurrency]);
	// Both asked; then w1, which took 3, is put back on its own boot pick (0). w3 is never asked.
	expect(sent).toEqual([
		['w1', 3],
		['w2', 3],
		['w1', 0]
	]);
});

test('a worker that refuses the put-back is logged by name with its line, and the save is still refused', async () => {
	const { app, hub, admin, answers } = boot();
	hub.handle(hello('w1', ['stems', 'align']));
	hub.handle(hello('w2', ['stems', 'align']));
	answers.set('w1', (cmd) => (cmd.concurrency === 0 ? 'stuck on 3' : true));
	answers.set('w2', (cmd) => (cmd.concurrency === 3 ? 'busy' : true));
	const warn = spyOn(console, 'warn').mockImplementation(() => {});
	try {
		await refused(await putProfile(event(admin, {}, { stems: { concurrency: 3 } }, 'PUT')), 422);
		const lines = warn.mock.calls.map((c) => String(c[0]));
		expect(lines.filter((l) => l.includes('did not go back'))).toEqual([
			'[settings] worker w1 did not go back to 0 jobs at once after a refused save: stuck on 3'
		]);
	} finally {
		warn.mockRestore();
	}
	expect(app.settings.getProfile().stems.concurrency).toBe(0);
});

test('a worker that does not answer refuses the change once the wait runs out', async () => {
	const silent = new WorkerHub({
		jobs: new JobRepository(migratedDb()),
		registry: (() => {
			const r = new WorkerRegistry();
			r.hello('w9', ['stems'], 1, '1', T0);
			return r;
		})(),
		mediaById: new Map(),
		toWorker: () => {},
		broadcast: () => {},
		now: () => T0,
		queueEntries: () => []
	});
	expect(await silent.configure('w9', { concurrency: 2 }, 20)).toEqual({
		ok: false,
		error: 'the worker did not answer in 0 s'
	});
	// Not asked at all: A-08 says "{worker} went offline" from the 503 this becomes.
	expect(await silent.configure('nobody', { concurrency: 2 }, 20)).toEqual({
		ok: false,
		offline: true,
		error: 'the worker is offline'
	});
	// An ack for another worker's ask, or after the wait, changes nothing.
	silent.handle({ type: 'worker:config-ack', workerId: 'w9', configId: 'not-asked', ok: true });
});

test('the count the admin set is sent again after every hello, since a worker forgets it on restart', async () => {
	const db = migratedDb();
	const first = boot(db);
	first.hub.handle(hello('w1', ['stems']));
	await ok(await putSettings(event(first.admin, { id: 'w1' }, { stems: { concurrency: 2 } }, 'PUT')));
	const { hub, configs } = boot(db);
	hub.handle(hello('w1', ['stems']));
	expect(configs.map((c) => [c.workerId, c.cmd.concurrency])).toEqual([['w1', 2]]);
	// A worker with no count set by the admin is left on its own pick.
	hub.handle(hello('w2', ['stems']));
	expect(configs).toHaveLength(1);
});

test('every profile and worker settings route is admin only', async () => {
	boot();
	const guest = jar();
	for (const res of [
		await getProfile(event(guest)),
		await putProfile(event(guest, {}, { maxQualityRank: 1 }, 'PUT')),
		await getSettings(event(guest, { id: 'w1' })),
		await putSettings(event(guest, { id: 'w1' }, {}, 'PUT')),
		await reset(event(guest, { id: 'w1', key: 'stems.model' }, undefined, 'DELETE'))
	])
		expect(res.status).toBe(401);
});
