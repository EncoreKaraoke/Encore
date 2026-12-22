// ENC-API-080 (D-15 B1, DL-OWN-09): saved workers through the real hub hello and the admin handlers.
import { test, expect, afterEach, jest, spyOn } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { WORKER_ROWS_MAX } from '$lib/server/jobs/saved-workers';
import { SavedWorkers } from '$lib/server/jobs/saved-workers-repository';
import { WorkerHub } from '$lib/server/jobs/worker-hub';
import type { DB } from '$lib/server/db/index';
import { GET as list } from '$routes/api/admin/workers/+server';
import { PATCH as rename, DELETE as forget } from '$routes/api/admin/workers/[id]/+server';
import { POST as restore } from '$routes/api/admin/workers/[id]/restore/+server';
import { GET as jobsOf } from '$routes/api/admin/workers/[id]/jobs/+server';
import { createSigner } from '$lib/server/signed-token';
import type { ApiError, ApiOk, Worker, WorkerMessage } from '$lib/contract';
import { routeEvent } from '../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const KEY = 'correct-horse-battery-staple-admin';
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;
const PLATFORM = 'Linux-6.8.0-x86_64-with-glibc2.39';

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

/** One boot of the box over `db`: a fresh registry and hub, as after a restart. */
function boot(db: DB) {
	const workers = new WorkerRegistry();
	const savedWorkers = new SavedWorkers(db);
	const attempts = new AttemptLedger(db);
	const jobs = new JobRepository(db, attempts);
	const hub = new WorkerHub({
		jobs,
		attempts,
		registry: workers,
		savedWorkers,
		mediaById: new Map(),
		toWorker: () => {},
		broadcast: () => {},
		now: () => T0,
		queueEntries: () => []
	});
	let clock = T0;
	const app = {
		db,
		workers,
		savedWorkers,
		jobs,
		attempts,
		hostKey: new HostKey(new KeySessions(db), KEY),
		signer: createSigner(undefined, () => clock),
		now: () => clock,
		// The job-list route reads names, titles and hidden songs through these (metricsContext).
		mediaById: new Map(),
		media: { byId: () => null }
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const admin = jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) });
	return { app, hub, admin, at: (ms: number) => (clock = ms) };
}

function jar(initial: Record<string, string> = {}) {
	const values = new Map(Object.entries(initial));
	return { get: (n: string) => values.get(n), set: (n: string, v: string) => void values.set(n, v) };
}

function event(cookies: ReturnType<typeof jar>, params: Record<string, string> = {}, body?: unknown, method = 'GET') {
	const request = new Request(new URL('/x', ORIGIN), {
		method,
		headers: { host: '192.168.1.20:3000', 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	return routeEvent({ request, url: new URL('/x', ORIGIN), cookies, params, route: { id: '/x' } }) as never;
}

const hello = (workerId: string, extraHost: Record<string, unknown> = {}): WorkerMessage =>
	({
		type: 'worker:hello',
		workerId,
		capabilities: ['fetch:ytdlp', 'stems'],
		concurrency: 2,
		version: '1.2.3',
		host: {
			platform: PLATFORM,
			machine: 'x86_64',
			cpuCount: 16,
			accelerator: 'cuda',
			deviceName: 'RTX 3060',
			vramBytes: 12 * 1024 ** 3,
			memoryBytes: 32 * 1024 ** 3, // GiB, as the worker measures it: 32, not 34.4
			...extraHost
		}
	}) as WorkerMessage;

async function workers(admin: ReturnType<typeof jar>): Promise<Worker[]> {
	const res = await list(event(admin));
	expect(res.status).toBe(200);
	return ((await res.json()) as ApiOk<Worker[]>).data;
}

test('a worker that connects once is listed after a restart as offline', async () => {
	const db = migratedDb();
	const first = boot(db);
	first.hub.handle(hello('stage-gpu'));
	expect((await workers(first.admin)).map((w) => [w.id, w.status])).toEqual([['stage-gpu', 'idle']]);

	const again = boot(db);
	const [w] = await workers(again.admin);
	expect(w).toMatchObject({
		id: 'stage-gpu',
		name: 'stage-gpu',
		status: 'offline',
		lastSeen: new Date(T0).toISOString(),
		machine: { host: `${PLATFORM} x86_64`, platform: `${PLATFORM} x86_64`, cpus: 16, memGb: 32 },
		device: { kind: 'gpu', gpu: 'RTX 3060', gpuMemGb: 12 },
		does: { fetch: true, stems: true, align: false },
		differs: 0,
		version: '1.2.3'
	});
});

test("A-08 Runs in: the hello's container engine is kept across a restart; an older worker's hello has none", async () => {
	const db = migratedDb();
	const first = boot(db);
	first.hub.handle(hello('docker', { container: true, containerEngine: 'docker' }));
	first.hub.handle(hello('podman', { container: true, containerEngine: 'podman' }));
	first.hub.handle(hello('flag-only', { container: true }));
	first.hub.handle(hello('direct', { container: false }));
	first.hub.handle(hello('older'));
	first.hub.handle(hello('odd', { container: 'yes', containerEngine: 'lxc' }));
	const runsIn = (ws: Worker[]) => Object.fromEntries(ws.map((w) => [w.id, w.machine.container]));
	const want: Record<string, Worker['machine']['container']> = {
		docker: 'docker',
		podman: 'podman',
		'flag-only': 'docker',
		direct: false,
		older: undefined,
		odd: undefined
	};
	expect(runsIn(await workers(first.admin))).toEqual(want);
	expect(runsIn(await workers(boot(db).admin))).toEqual(want);
});

test('Forget on an online worker is refused; offline it is forgotten', async () => {
	const db = migratedDb();
	const live = boot(db);
	live.hub.handle(hello('w1'));
	const refused = await forget(event(live.admin, { id: 'w1' }, undefined, 'DELETE'));
	expect(refused.status).toBe(409);
	expect(((await refused.json()) as ApiError).code).toBe('stale');
	expect(await workers(live.admin)).toHaveLength(1);

	const later = boot(db);
	expect((await forget(event(later.admin, { id: 'w1' }, undefined, 'DELETE'))).status).toBe(200);
	expect(await workers(later.admin)).toEqual([]);
	expect((await forget(event(later.admin, { id: 'w1' }, undefined, 'DELETE'))).status).toBe(404);
});

test('D-46, A-08-AT-05: Forget answers a 10 s Undo: Restore brings it back with its name, overrides and settings; later it is 410', async () => {
	const db = migratedDb();
	boot(db).hub.handle(hello('w1'));
	const b = boot(db);
	await rename(event(b.admin, { id: 'w1' }, { name: 'Stage GPU' }, 'PATCH'));
	const settings = { overrides: { stems: { model: 'htdemucs_6s' } }, off: ['fetch' as const] };
	b.app.savedWorkers.setSettings('w1', settings);
	const res = await forget(event(b.admin, { id: 'w1' }, undefined, 'DELETE'));
	const { undo, undoMs } = ((await res.json()) as ApiOk<{ undo: string; undoMs: number }>).data;
	expect(undoMs).toBe(10_000);
	expect(await workers(b.admin)).toEqual([]);

	// Not this worker's token, no token, a non-admin: refused.
	expect((await restore(event(b.admin, { id: 'w2' }, { undo }, 'POST'))).status).toBe(410);
	expect((await restore(event(b.admin, { id: 'w1' }, {}, 'POST'))).status).toBe(400);
	expect((await restore(event(jar(), { id: 'w1' }, { undo }, 'POST'))).status).toBe(401);

	b.at(T0 + 9_000);
	const back = await restore(event(b.admin, { id: 'w1' }, { undo }, 'POST'));
	expect(back.status).toBe(200);
	const { worker } = ((await back.json()) as ApiOk<{ worker: Worker }>).data;
	expect([worker.id, worker.name, worker.does.fetch, worker.differs]).toEqual(['w1', 'Stage GPU', false, 1]);
	expect(b.app.savedWorkers.settings('w1')).toEqual(settings);
	// A token is good once.
	expect((await restore(event(b.admin, { id: 'w1' }, { undo }, 'POST'))).status).toBe(410);

	const again = await forget(event(b.admin, { id: 'w1' }, undefined, 'DELETE'));
	const late = ((await again.json()) as ApiOk<{ undo: string }>).data.undo;
	b.at(T0 + 9_000 + 10_001);
	expect(((await (await restore(event(b.admin, { id: 'w1' }, { undo: late }, 'POST'))).json()) as ApiError).code).toBe(
		'undo_expired'
	);
	// The window's end deletes the row; a restart does too, for a timer it cut short.
	b.app.savedWorkers.purge(T0 + 9_000);
	expect(b.app.savedWorkers.restore('w1')).toBe(false);
});

test("#3836 Forget's purge timer purges the app it was set on, even once another app (or none) is installed", async () => {
	jest.useFakeTimers();
	try {
		const db = migratedDb();
		boot(db).hub.handle(hello('w1'));
		const b = boot(db);
		expect((await forget(event(b.admin, { id: 'w1' }, undefined, 'DELETE'))).status).toBe(200);
		const other = boot(migratedDb());
		other.hub.handle(hello('w9'));
		other.app.savedWorkers.forget('w9', T0);
		delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
		jest.advanceTimersByTime(10_000);
		expect(b.app.savedWorkers.restore('w1')).toBe(false);
		expect(other.app.savedWorkers.restore('w9')).toBe(true);
	} finally {
		jest.useRealTimers();
	}
});

test('D-46 a forgotten worker that says hello again is back, settings and all', async () => {
	const db = migratedDb();
	const b = boot(db);
	b.hub.handle(hello('w1'));
	b.app.savedWorkers.setSettings('w1', { overrides: {}, off: ['stems'] });
	b.app.savedWorkers.forget('w1', T0);
	expect(b.app.savedWorkers.get('w1')).toBeNull();
	boot(db).hub.handle(hello('w1'));
	expect(b.app.savedWorkers.settings('w1')?.off).toEqual(['stems']);
});

test('D-46 a worker’s jobs: newest first, every outcome, ?limit up to 50; 404 for an unknown worker', async () => {
	const db = migratedDb();
	const b = boot(db);
	b.hub.handle(hello('w1'));
	const job = (id: string, at: number, outcome: 'ready' | 'failed' | 'abandoned') => {
		seedRows(db, { media: [`m-${id}`] });
		b.app.attempts.open({ id, mediaId: `m-${id}`, processingId: `p-${id}`, jobType: 'stems:demucs' } as never, at);
		b.app.attempts.assigned(id, 'w1', { device: 'cuda' }, at + 1);
		b.app.attempts.closed(id, outcome, at + 2, outcome === 'failed' ? 'CUDA out of memory' : null);
	};
	job('j1', T0, 'ready');
	job('j2', T0 + 10, 'failed');
	job('j3', T0 + 20, 'abandoned');
	const items = async (q = '') => {
		const res = await jobsOf({ ...(event(b.admin, { id: 'w1' }) as object), url: new URL(`/x${q}`, ORIGIN) } as never);
		return res.status === 200
			? ((await res.json()) as ApiOk<{ items: { jobId: string; outcome: string }[] }>).data.items
			: res.status;
	};
	expect(((await items()) as { jobId: string; outcome: string }[]).map((i) => [i.jobId, i.outcome])).toEqual([
		['j3', 'retried'],
		['j2', 'failed'],
		['j1', 'ready']
	]);
	expect(((await items('?limit=1')) as unknown[]).length).toBe(1);
	expect(await items('?limit=51')).toBe(400);
	expect(await items('?limit=0')).toBe(400);
	expect((await jobsOf(event(b.admin, { id: 'nope' }))).status).toBe(404);
	expect((await jobsOf(event(jar(), { id: 'w1' }))).status).toBe(401);
});

test('#5035: a hidden song’s several attempts are left out before the limit, so the page is still full', () => {
	const b = boot(migratedDb());
	b.hub.handle(hello('w1'));
	const job = (id: string, mediaId: string, at: number) => {
		seedRows(b.app.db, { media: [mediaId] });
		b.app.attempts.open({ id, mediaId, processingId: `p-${id}`, jobType: 'stems:demucs' } as never, at);
		b.app.attempts.assigned(id, 'w1', { device: 'cuda' }, at + 1);
		b.app.attempts.closed(id, 'ready', at + 2, null);
	};
	for (let i = 0; i < 4; i++) job(`old${i}`, `m-${i}`, T0 + i * 10);
	// The newest three are one waiting surprise's song: fetch, stems and a retry.
	for (let i = 0; i < 3; i++) job(`s${i}`, 'm-surprise', T0 + 100 + i * 10);
	const page = b.app.attempts.finishedIn(
		{ fromMs: 0, toMs: Number.MAX_SAFE_INTEGER, workerId: 'w1', notMedia: new Set(['m-surprise']) },
		3
	);
	expect(page.map((a) => a.mediaId)).toEqual(['m-3', 'm-2', 'm-1']);
});

test('machine.host is the platform string and no OS hostname is stored in last_hello (DL-OWN-09)', async () => {
	const db = migratedDb();
	const { hub, admin, app } = boot(db);
	hub.handle(hello('w1', { hostname: 'karaoke-den.lan', node: 'karaoke-den.lan' }));
	const [w] = await workers(admin);
	expect(w!.machine.host).toBe(w!.machine.platform);
	const row = app.savedWorkers.get('w1')!;
	expect(row.lastHello).not.toContain('karaoke-den');
	expect(Object.keys(JSON.parse(row.lastHello).host).sort()).toEqual([
		'accelerator',
		'cpuCount',
		'deviceName',
		'machine',
		'memoryBytes',
		'platform',
		'vramBytes'
	]);
});

test('rename trims to 1-24 chars and keeps the id; unknown ids and non-admins are refused', async () => {
	const db = migratedDb();
	const { hub, admin } = boot(db);
	hub.handle(hello('w1'));
	const ok = await rename(event(admin, { id: 'w1' }, { name: '  Kitchen laptop ' }, 'PATCH'));
	expect(((await ok.json()) as ApiOk<{ name: string }>).data).toEqual({ name: 'Kitchen laptop' });
	expect((await workers(admin))[0]).toMatchObject({ id: 'w1', name: 'Kitchen laptop' });
	for (const name of ['   ', 'x'.repeat(25), 7])
		expect((await rename(event(admin, { id: 'w1' }, { name }, 'PATCH'))).status).toBe(400);
	expect((await rename(event(admin, { id: 'nope' }, { name: 'A' }, 'PATCH'))).status).toBe(404);
	expect((await list(event(jar()))).status).toBe(401);
	expect((await forget(event(jar(), { id: 'w1' }, undefined, 'DELETE'))).status).toBe(401);
});

test('a second hello keeps the saved name and first-seen time', async () => {
	const db = migratedDb();
	const { hub, admin, app } = boot(db);
	hub.handle(hello('w1'));
	await rename(event(admin, { id: 'w1' }, { name: 'Stage' }, 'PATCH'));
	hub.handle({ ...(hello('w1') as object), version: '1.2.4' } as WorkerMessage);
	expect(app.savedWorkers.get('w1')).toMatchObject({ name: 'Stage', firstSeen: T0 });
	expect((await workers(admin))[0]!.version).toBe('1.2.4');
});

test('the 24-character name limit counts code points, so emoji are one each', async () => {
	const db = migratedDb();
	const { hub, admin } = boot(db);
	hub.handle(hello('w1'));
	const name = '🎤'.repeat(24); // 48 UTF-16 units
	const ok = await rename(event(admin, { id: 'w1' }, { name }, 'PATCH'));
	expect(((await ok.json()) as ApiOk<{ name: string }>).data).toEqual({ name });
	expect((await rename(event(admin, { id: 'w1' }, { name: name + '🎤' }, 'PATCH'))).status).toBe(400);
});

test('a database error saving the worker is logged and the handshake still completes', () => {
	const db = migratedDb();
	const registry = new WorkerRegistry();
	const attempts = new AttemptLedger(db);
	const sent: string[] = [];
	const warn = spyOn(console, 'warn').mockImplementation(() => {});
	try {
		const hub = new WorkerHub({
			jobs: new JobRepository(db, attempts),
			attempts,
			registry,
			savedWorkers: {
				seen: () => {
					throw new Error('SQLITE_BUSY: database is locked');
				},
				catalogued: () => {},
				settings: () => null
			},
			mediaById: new Map(),
			toWorker: (_id, cmd) => sent.push(cmd.type),
			broadcast: () => {},
			now: () => T0,
			queueEntries: () => []
		});
		hub.handle(hello('w1'));
		expect(sent).toContain('worker:welcome');
		expect(registry.get('w1')).not.toBeNull();
		expect(warn.mock.calls.flat().join(' ')).toContain('could not save worker w1: SQLITE_BUSY');
	} finally {
		warn.mockRestore();
	}
});

test('a 65th new worker is logged as not saved and still registers (DL-BLD-35)', async () => {
	const db = migratedDb();
	const { hub, admin, app } = boot(db);
	for (let i = 0; i < WORKER_ROWS_MAX; i++) hub.handle(hello(`w${i}`));
	const warn = spyOn(console, 'warn').mockImplementation(() => {});
	try {
		hub.handle(hello('extra'));
		expect(warn.mock.calls.flat().join(' ')).toContain(
			`worker extra not saved: the box already keeps ${WORKER_ROWS_MAX}`
		);
	} finally {
		warn.mockRestore();
	}
	expect(app.workers.get('extra')).not.toBeNull();
	expect(await workers(admin)).toHaveLength(WORKER_ROWS_MAX);
});

test('a connected worker carries the profile its hello resolved; offline it has none', async () => {
	const db = migratedDb();
	const first = boot(db);
	first.hub.handle({ ...hello('stage-gpu'), backend: 'torch', device: 'cuda', threads: 16 } as WorkerMessage);
	expect((await workers(first.admin))[0]!.profile).toMatchObject({ backend: 'torch', device: 'cuda', threads: 16 });
	expect((await workers(boot(db).admin))[0]!.profile).toBeUndefined();
});
