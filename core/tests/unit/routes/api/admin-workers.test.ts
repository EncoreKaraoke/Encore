// ENC-API-080 (D-15 B1, DL-OWN-09): saved workers through the real hub hello and the admin handlers.
import { test, expect, afterEach, spyOn } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { AttemptLedger } from '$lib/server/jobs/attempts';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { SavedWorkers, WORKER_ROWS_MAX } from '$lib/server/jobs/saved-workers';
import { WorkerHub } from '$lib/server/jobs/worker-hub';
import type { DB } from '$lib/server/db/index';
import { GET as list } from '$routes/api/admin/workers/+server';
import { PATCH as rename, DELETE as forget } from '$routes/api/admin/workers/[id]/+server';
import type { ApiError, ApiOk, Worker, WorkerMessage } from '$lib/contract';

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
	const app = { db, workers, savedWorkers, jobs, hostKey: new HostKey(db, KEY), now: () => T0 };
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const admin = jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) });
	return { app, hub, admin };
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
	return { request, url: new URL('/x', ORIGIN), cookies, params, route: { id: '/x' } } as never;
}

const hello = (workerId: string, extraHost: Record<string, unknown> = {}): WorkerMessage =>
	({
		type: 'worker:hello',
		workerId,
		capabilities: ['fetch', 'stems'],
		concurrency: 2,
		version: '1.2.3',
		host: {
			platform: PLATFORM,
			machine: 'x86_64',
			cpuCount: 16,
			accelerator: 'cuda',
			deviceName: 'RTX 3060',
			vramBytes: 12e9,
			memoryBytes: 32e9,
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
