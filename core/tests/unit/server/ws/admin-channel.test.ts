// ENC-API-092 (D-45): the admin channel. A snapshot on hello, the parts that changed each 250 ms window, nothing
// when nothing did, 4401 when the session ends; and Needs you in A-06's order, from the room's own check facts.
import { test, expect } from 'bun:test';
import {
	DEFAULT_MODEL_PROFILE,
	type AdminDelta,
	type AdminFrame,
	type AdminSnapshot,
	type Check,
	type Job,
	type JobType,
	type NeedsYouItem
} from '$lib/contract';
import { buildHubDeps, type HubApp } from '$lib/server/app';
import { adminQueue, failedAttempts, failedSongs, needsYouOf, type AdminApp } from '$lib/server/admin/snapshot';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { FAILED_TONIGHT_MS, JobRepository } from '$lib/server/jobs/repository';
import { jobs } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { ADMIN_WINDOW_MS, adminDeltas, createAdminChannel, seenOf } from '$lib/server/ws/admin';
import { cookieOf } from '$lib/server/admin/session';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { NeedsYouSeen } from '$lib/server/admin/needs-you-seen-repository';
import { LyricsReports } from '$lib/server/songs/lyrics-reports-repository';
import type { Ws } from '$lib/server/ws/socket-data';

const T0 = 1_700_000_000_000;
const KEY = 'live-key';
type SnapshotApp = Parameters<typeof failedSongs>[0];

function harness() {
	let now = T0;
	let keyAlive = true;
	let checks: Check[] = [];
	let space: { freeBytes: number; songs: number } | null = null;
	const db = migratedDb();
	const app = {
		needsYouSeen: new NeedsYouSeen(db),
		lyricsReports: new LyricsReports(db),
		now: () => now,
		activeRoomId: 'r1',
		hostKey: { isHost: (t?: string | null) => keyAlive && t === KEY, until: () => T0 + 3_600_000 },
		people: { adminName: () => 'Sam', byDevice: () => null, loginOf: () => null },
		jobs: { listByStatus: () => [], mediaFailedSince: () => [] },
		attempts: { failedSince: () => 0, openFor: () => null },
		media: { listReady: () => [] },
		savedWorkers: { all: () => [] },
		workers: { get: () => null },
		workerHub: { workers: () => [], held: () => false },
		settings: {
			getJobSettings: () => ({}),
			getProfile: () => DEFAULT_MODEL_PROFILE,
			getGlobal: () => ({ maxPhones: 20 }),
			getRoom: () => ({ presenceGraceMinutes: 10 })
		},
		checks: { list: () => checks, space: () => space },
		rooms: { byId: () => ({ id: 'r1', code: 'ABCD', createdAt: T0 }), host: () => null },
		singers: { byId: () => null, listPublic: () => [] },
		presence: { online: () => [], stateOf: () => 'gone' },
		nights: { closedAt: () => null },
		state: { entries: [] },
		mediaById: new Map()
	} as unknown as AdminApp;

	let tick: (() => void) | null = null;
	const channel = createAdminChannel(app, {
		every: (ms, run) => {
			expect(ms).toBe(ADMIN_WINDOW_MS);
			tick = run;
			return 1;
		},
		stop: () => (tick = null)
	});
	const frames: AdminFrame[] = [];
	let closed: number | null = null;
	const ws = {
		data: {},
		send: (s: string) => frames.push(JSON.parse(s) as AdminFrame),
		close: (code: number) => (closed = code)
	} as unknown as Ws;
	return {
		app,
		channel,
		ws,
		frames,
		closed: () => closed,
		window: () => {
			now += ADMIN_WINDOW_MS;
			tick?.();
		},
		ticking: () => tick !== null,
		setChecks: (c: Check[]) => (checks = c),
		setSpace: (sp: typeof space) => (space = sp),
		revoke: () => (keyAlive = false)
	};
}
const hello = (h: ReturnType<typeof harness>, extra: object = {}) =>
	h.channel.message(h.ws, JSON.stringify({ t: 'hello', ...extra }));
const ask: Check = {
	id: 'make',
	name: 'Make',
	state: 'not-ready',
	line: '',
	box: true,
	askedAdmin: { by: { singerId: 's-theo' }, at: new Date(T0).toISOString(), admin: 'Sam' },
	lastChecked: new Date(T0).toISOString()
};

test('hello gets the whole AdminSnapshot; an up-to-date hello gets nothing; resync gets it again', () => {
	const h = harness();
	h.channel.open(h.ws, { key: KEY });
	hello(h);
	const [snap] = h.frames;
	expect(snap?.t).toBe('snapshot');
	const room = (snap as Extract<AdminFrame, { t: 'snapshot' }>).room;
	expect(room.session.via).toBe('key');
	expect(room.box.adminName).toBe('Sam');
	expect(room.needsYou.map((i) => i.kind)).toContain('no-worker');
	// #4991: no space read yet is no figure, not 0 GB.
	expect(room.storage.freeGb).toBeNull();
	hello(h, { epoch: h.channel.epoch, rev: 0 });
	expect(h.frames).toHaveLength(1);
	h.channel.message(h.ws, JSON.stringify({ t: 'resync' }));
	expect(h.frames.map((f) => f.t)).toEqual(['snapshot', 'snapshot']);
	h.channel.message(h.ws, JSON.stringify({ t: 'hb' }));
	expect(h.frames).toHaveLength(2);
});

test('ENC-API-092 AC2: a new needs-you item reaches a connected admin within one 250 ms window, and nothing moves otherwise', () => {
	const h = harness();
	h.channel.open(h.ws, { key: KEY });
	hello(h);
	h.window();
	h.window();
	// Nothing changed: no frame, however many windows pass (each item keeps its first-seen time).
	expect(h.frames).toHaveLength(1);

	h.setChecks([ask]);
	h.window();
	expect(h.frames).toHaveLength(2);
	const delta = h.frames[1] as Extract<AdminFrame, { t: 'delta' }>;
	expect([delta.t, delta.epoch, delta.from, delta.rev]).toEqual(['delta', h.channel.epoch, 1, 1]);
	const ny = delta.d.find((d): d is Extract<AdminDelta, { type: 'admin.needs-you' }> => d.type === 'admin.needs-you');
	expect(ny?.items.map((i) => i.id)).toEqual(['no-worker', 'plain-http', 'ask-make']);
	h.window();
	expect(h.frames).toHaveLength(2);
});

test('the session ending closes the socket with 4401, and the window stops once no admin is left', () => {
	const h = harness();
	h.channel.open(h.ws, { key: KEY });
	hello(h);
	expect(h.ticking()).toBe(true);
	h.revoke();
	h.window();
	expect(h.closed()).toBe(4401);
	h.window();
	expect(h.ticking()).toBe(false);
	// A session that ended before the open is closed at once.
	const late = harness();
	late.revoke();
	late.channel.open(late.ws, { key: KEY });
	expect(late.closed()).toBe(4401);
});

test('Needs you keeps A-06’s order; three or more offline workers are one item, one or two are one each', () => {
	const at = () => 'T';
	const w = (id: string, status: 'offline' | 'idle') => ({ id, name: id.toUpperCase(), status });
	const base = { blocked: [], online: 1, checks: [], https: true };
	const two = needsYouOf({ ...base, workers: [w('a', 'offline'), w('b', 'offline'), w('c', 'idle')] }, at);
	expect(two.map((i) => i.id)).toEqual(['worker-offline-a', 'worker-offline-b']);
	const many = needsYouOf({ ...base, workers: ['a', 'b', 'c', 'd'].map((id) => w(id, 'offline')) }, at);
	expect(many).toEqual([
		{
			id: 'worker-offline-many',
			level: 'warn',
			kind: 'worker-offline-many',
			params: { n: 4, names: 'A, B, C', more: 1 },
			at: 'T'
		}
	] satisfies NeedsYouItem[]);
	const space: Check = { ...ask, id: 'space', askedAdmin: undefined };
	const all = needsYouOf(
		{ workers: [w('a', 'offline')], blocked: ['stems'], online: 1, checks: [ask, space], https: false },
		at
	);
	expect(all.map((i) => i.kind)).toEqual(['blocked', 'worker-offline', 'storage-low', 'plain-http', 'ask']);
	// D-46: an item marked seen stays, with `seen` set; the rest carry no flag.
	const seen = needsYouOf(
		{ workers: [], blocked: [], online: 1, checks: [ask], https: true, seen: new Set(['ask-make']) },
		at
	);
	expect(seen.map((i) => [i.id, i.seen])).toEqual([['ask-make', true]]);
	expect(all.every((i) => i.seen === undefined)).toBe(true);
	// A-06's "{name} asked about …": the asker's name rides on the item, and none is sent when it isn't known.
	expect(all.find((i) => i.kind === 'ask')?.params).toEqual({});
	const named = needsYouOf({ ...base, workers: [], checks: [ask], nameOf: () => 'Sam' }, at);
	expect(named.find((i) => i.kind === 'ask')?.params).toEqual({ name: 'Sam' });
	// No worker online at all is one `no-worker`, never `blocked` too.
	expect(
		needsYouOf({ ...base, online: 0, blocked: ['fetch', 'stems', 'align'], workers: [] }, at).map((i) => i.kind)
	).toEqual(['no-worker']);
});

test('#3325: a song that failed tonight is its own row, after plain http and before the asks', () => {
	const failed = [
		{ mediaId: 'm1', song: 'Jolene', job: 'stems', worker: 'GPU', reason: 'hung', singer: 'Kai', at: 'F' },
		{ mediaId: 'm2', song: 'Valerie', job: 'fetch', worker: '', reason: 'removed', at: 'G' }
	];
	const items = needsYouOf({ workers: [], blocked: [], online: 1, checks: [ask], https: false, failed }, () => 'T');
	expect(items.map((i) => i.id)).toEqual(['plain-http', 'failed-song-m1', 'failed-song-m2', 'ask-make']);
	expect(items[1]).toEqual({
		id: 'failed-song-m1',
		level: 'info',
		kind: 'failed-song',
		params: { song: 'Jolene', mediaId: 'm1', job: 'stems', worker: 'GPU', reason: 'hung', singer: 'Kai' },
		at: 'F'
	});
	// Nobody waiting: no singer, so A-06 says "Nobody was waiting for it".
	expect(items[2]?.params).not.toHaveProperty('singer');
});

test('#3325: failedSongs lists each song whose last step failed tonight, with its worker, cause and singer', () => {
	const H = 3_600_000;
	const job = (id: string, mediaId: string, o: Partial<Job>): Job =>
		({
			id,
			mediaId,
			jobType: 'stems',
			status: 'failed',
			singerId: null,
			workerId: 'w1',
			error: null,
			updatedAt: T0,
			...o
		}) as Job;
	const jobs = [
		job('j1', 'oom', { error: 'CUDA out of memory', singerId: 's-kai' }),
		job('j2', 'odd', { jobType: 'fetch', workerId: 'gone', error: 'exit code 3' }),
		// Older than tonight, and one tried again since (its last step is a newer, queued job): neither is listed.
		job('j3', 'old', { updatedAt: T0 - 13 * H }),
		job('j4', 'again', {})
	];
	const app = {
		now: () => T0 + H,
		jobs: {
			// The repository's window query (its own test below); every failed job is never listed.
			mediaFailedSince: (since: number) => [...new Set(jobs.filter((j) => j.updatedAt >= since).map((j) => j.mediaId))],
			lastChainJob: (id: string) => jobs.find((j) => j.mediaId === id) ?? null,
			songFailed: (id: string) => id !== 'again'
		},
		media: { byId: (id: string) => (id === 'oom' ? { title: 'Jolene' } : undefined) },
		singers: { byId: (id: string) => (id === 's-kai' ? { displayName: 'Kai' } : null) }
	} as unknown as SnapshotApp;
	expect(failedSongs(app, (id) => (id === 'w1' ? 'Stage GPU' : undefined))).toEqual([
		{
			mediaId: 'oom',
			song: 'Jolene',
			job: 'stems',
			worker: 'Stage GPU',
			reason: 'out-of-memory',
			singer: 'Kai',
			at: new Date(T0).toISOString()
		},
		// No title, no known worker, no class: the ids and the worker's own line stand in.
		{ mediaId: 'odd', song: 'odd', job: 'fetch', worker: 'gone', reason: 'exit code 3', at: new Date(T0).toISOString() }
	]);
});

test('#4867: a failed song names the song its turn picked instead, until an Undo or another swap takes it back', () => {
	const entries = [{ id: 'e1', singerId: 's-kai', mediaId: 'wonder', status: 'queued' }];
	const app = {
		now: () => T0,
		state: { entries },
		failedSwaps: new Map([['oom', { jobId: 'j1', turnId: 'e1', mediaId: 'wonder' }]]),
		jobs: {
			mediaFailedSince: () => ['oom'],
			lastChainJob: () =>
				({
					id: 'j1',
					mediaId: 'oom',
					jobType: 'stems',
					status: 'failed',
					singerId: 's-kai',
					workerId: 'w1',
					error: null,
					updatedAt: T0
				}) as Job,
			songFailed: () => true
		},
		media: { byId: (id: string) => ({ title: id === 'wonder' ? 'Wonderwall' : 'Jolene' }) },
		singers: { byId: () => ({ displayName: 'Kai' }) }
	} as unknown as SnapshotApp;
	expect(failedSongs(app, () => 'Stage GPU')[0]?.swap).toBe('Wonderwall');
	// The turn was sung (gone from the line): what they picked still stands.
	entries.length = 0;
	expect(failedSongs(app, () => 'Stage GPU')[0]?.swap).toBe('Wonderwall');
	// Undone: the turn holds the failed song again.
	entries.push({ id: 'e1', singerId: 's-kai', mediaId: 'oom', status: 'queued' });
	expect(failedSongs(app, () => 'Stage GPU')[0]).not.toHaveProperty('swap');
});

test('#4907 review: a song that fails again after a swapped, sung turn names no pick, and the old record is dropped', () => {
	// Kai's turn swapped away from the failed song and was sung; Try again, then the song failed again (job j2).
	const app = {
		now: () => T0,
		state: { entries: [] },
		failedSwaps: new Map([['oom', { jobId: 'j1', turnId: 'e1', mediaId: 'wonder' }]]),
		jobs: {
			mediaFailedSince: () => ['oom'],
			lastChainJob: () =>
				({
					id: 'j2',
					mediaId: 'oom',
					jobType: 'stems',
					status: 'failed',
					singerId: 's-jo',
					workerId: 'w1',
					error: null,
					updatedAt: T0
				}) as Job,
			songFailed: () => true
		},
		media: { byId: (id: string) => ({ title: id === 'wonder' ? 'Wonderwall' : 'Jolene' }) },
		singers: { byId: () => ({ displayName: 'Jo' }) }
	} as unknown as SnapshotApp;
	const [row] = failedSongs(app, () => 'Stage GPU');
	expect(row?.singer).toBe('Jo');
	expect(row).not.toHaveProperty('swap');
	expect(app.failedSwaps!.has('oom')).toBe(false);
});

test('#4867: a swap away from a song that failed tonight is remembered, and nothing else is', () => {
	const app = {
		now: () => T0,
		failedSwaps: new Map(),
		// Outside a command: nothing to roll back (#5740).
		state: { onRollback: () => {} },
		jobs: { songFailed: (id: string) => id === 'oom', lastChainJob: (id: string) => ({ id: `j-${id}` }) }
	} as unknown as HubApp;
	const noop = () => false;
	const deps = buildHubDeps(app, {
		broadcast: () => {},
		actorSingerId: undefined,
		listOnline: () => [],
		listAway: () => [],
		seenOp: noop,
		hasOp: noop
	});
	deps.onSwapped!('e1', 'oom', 'wonder');
	deps.onSwapped!('e2', 'fine', 'other');
	expect([...app.failedSwaps!]).toEqual([['oom', { jobId: 'j-oom', turnId: 'e1', mediaId: 'wonder' }]]);
});

test("#4568: the admin queue and Needs you leave out a waiting surprise's song until its turn starts", () => {
	const job = (id: string, mediaId: string, status: Job['status']): Job =>
		({
			id,
			mediaId,
			jobType: 'stems',
			status,
			singerId: 's-theo',
			workerId: 'w1',
			error: 'boom',
			updatedAt: T0
		}) as Job;
	const jobs = [job('j1', 'secret', 'running'), job('j2', 'open', 'running'), job('j3', 'secret2', 'queued')];
	const entries = [
		{ id: 'e1', singerId: 's-theo', mediaId: 'secret', status: 'queued', surprise: true },
		{ id: 'e2', singerId: 's-theo', mediaId: 'secret2', status: 'queued', surprise: true }
	];
	const app = {
		now: () => T0,
		state: { entries },
		jobs: {
			listByStatus: (...s: string[]) => jobs.filter((j) => s.includes(j.status)),
			mediaFailedSince: () => ['secret', 'open'],
			lastChainJob: (id: string) => jobs.find((j) => j.mediaId === id) ?? null,
			songFailed: () => true
		},
		workerHub: { workers: () => [{}], held: () => false },
		attempts: { openFor: () => null },
		mediaById: new Map([
			['secret', { title: 'Bohemian Rhapsody' }],
			['open', { title: 'Jolene' }]
		]),
		media: { byId: (id: string) => ({ title: id === 'secret' ? 'Bohemian Rhapsody' : 'Jolene' }) },
		singers: { byId: () => ({ id: 's-theo', displayName: 'Theo' }) }
	} as unknown as SnapshotApp;
	const queue = adminQueue(app);
	expect(queue.running.map((j) => j.mediaId)).toEqual(['open']);
	expect(queue.waiting).toEqual([]);
	expect(failedSongs(app, () => undefined).map((s) => s.mediaId)).toEqual(['open']);
	// Once the turn is on stage it is no surprise: both lists name it again.
	entries[0]!.status = 'playing';
	expect(adminQueue(app).running.map((j) => j.mediaId)).toEqual(['secret', 'open']);
	expect(failedSongs(app, () => undefined).map((s) => s.mediaId)).toEqual(['secret', 'open']);
});

test("#5202: a running job's since is its attempt's start, not the last progress report", () => {
	const running = { id: 'j1', mediaId: 'm', jobType: 'stems', status: 'running', createdAt: T0 - 9000, updatedAt: T0 };
	const app = {
		now: () => T0,
		state: { entries: [] },
		jobs: { listByStatus: (...s: string[]) => [running].filter((j) => s.includes(j.status)) },
		attempts: { openFor: (id: string) => (id === 'j1' ? { startedAt: T0 - 60_000, assignedAt: T0 - 61_000 } : null) },
		workerHub: { workers: () => [{}], held: () => false },
		mediaById: new Map([['m', { title: 'Jolene' }]]),
		singers: { byId: () => null }
	} as unknown as SnapshotApp;
	expect(adminQueue(app).running[0]!.since).toBe(new Date(T0 - 60_000).toISOString());
});

test('the deltas name only what moved: a worker added or gone, the queue, and the rest as one patch', () => {
	const snap = (over: Partial<AdminSnapshot>): AdminSnapshot =>
		({
			session: { until: 'U', via: 'key' },
			box: { version: 'dev', joinUrl: '', https: false, adminName: 'Sam' },
			workers: [],
			blocked: [],
			queue: { running: [], waiting: [] },
			needsYou: [],
			hidden: [],
			storage: { capGb: null, usedGb: 0, freeGb: 0, songsRoom: 0, diskFreeGb: 0, stopGb: 0, low: false },
			failedToday: { attempts: 0, newest: [] },
			openReports: 0,
			room: null,
			tvExtras: { defs: [], state: [] },
			...over
		}) as AdminSnapshot;
	const wk = (id: string) => ({ id, name: id }) as AdminSnapshot['workers'][number];
	const seen = seenOf(snap({ workers: [wk('a'), wk('b')] }), 3);
	const { d } = adminDeltas(seen, snap({ workers: [wk('a'), wk('c')], blocked: ['stems'] }));
	expect(d).toEqual([
		{ type: 'admin.worker', worker: wk('c') },
		{ type: 'admin.worker-remove', id: 'b' },
		{ type: 'admin.patch', patch: { blocked: ['stems'] } }
	]);
	expect(adminDeltas(seen, snap({ workers: [wk('a'), wk('b')] })).d).toEqual([]);
});

test('#3325: Failed today counts the attempts that failed in the last 12 h, from the attempt ledger', () => {
	const H = 3_600_000;
	const now = T0 + 24 * H;
	const ledger = new AttemptLedger(seedRows(migratedDb(), { media: ['m-a', 'm-b', 'm-c', 'm-d'] }));
	const end = (id: string, outcome: 'failed' | 'ready' | null, at: number) => {
		ledger.open({ id, mediaId: `m-${id}`, processingId: `p-${id}`, jobType: 'stems' }, at - 60_000);
		if (outcome) ledger.closed(id, outcome, at, outcome === 'failed' ? 'boom' : null);
	};
	end('a', 'failed', now - H);
	// A second attempt of the same job is a second row: both count.
	end('a', 'failed', now - 2 * H);
	end('b', 'failed', now - 13 * H);
	end('c', 'ready', now - H);
	end('d', null, now - H);
	expect(failedAttempts({ now: () => now, attempts: ledger } as unknown as SnapshotApp)).toBe(2);
});

test('#3325: the window queries read only the last 12 h of failures, never the older ones', () => {
	const H = 3_600_000;
	const now = T0 + 24 * H;
	const db = seedRows(migratedDb(), { media: ['tonight', 'last-week', 'yesterday', 'upgrade', 'm'] });
	const repo = new JobRepository(db);
	const failedAt = (mediaId: string, jobType: JobType, at: number) => {
		const j = repo.enqueue(mediaId, jobType, 0, at);
		db.update(jobs).set({ status: 'failed', updatedAt: at }).where(eq(jobs.id, j.id)).run();
	};
	failedAt('tonight', 'stems', now - H);
	failedAt('tonight', 'fetch', now - 2 * H);
	failedAt('last-week', 'stems', now - 7 * 24 * H);
	failedAt('yesterday', 'align', now - 13 * H);
	// Not a readiness step: an upgrade's failure is never A-06's row.
	failedAt('upgrade', 'stems-upgrade', now - H);
	expect(repo.mediaFailedSince(now - FAILED_TONIGHT_MS)).toEqual(['tonight']);
	const ledger = new AttemptLedger(db);
	ledger.open({ id: 'old', mediaId: 'm', processingId: 'p', jobType: 'stems' }, now - 14 * H);
	ledger.closed('old', 'failed', now - 13 * H, 'boom');
	expect(ledger.failedSince(now - FAILED_TONIGHT_MS)).toBe(0);
});

test('cookieOf reads one cookie by name and nothing else', () => {
	expect(cookieOf('a=1; encore_admin=tok=x; b=2', 'encore_admin')).toBe('tok=x');
	expect(cookieOf('xencore_admin=1', 'encore_admin')).toBeUndefined();
	expect(cookieOf(null, 'encore_admin')).toBeUndefined();
});

test("#4991: the snapshot's free space is the space check's", () => {
	const h = harness();
	h.setSpace({ freeBytes: 22.84e9, songs: 400 });
	h.channel.open(h.ws, { key: KEY });
	hello(h);
	const room = (h.frames[0] as Extract<AdminFrame, { t: 'snapshot' }>).room;
	expect(room.storage).toMatchObject({ freeGb: 22.8, songsRoom: 400 });
});

test('#4992: a hide by an admin with no phone in the room names the box admin', () => {
	const h = harness();
	h.setChecks([{ ...ask, id: 'space', hiddenForRoom: { by: { singerId: '' }, at: new Date(T0).toISOString() } }]);
	h.channel.open(h.ws, { key: KEY });
	hello(h);
	const room = (h.frames[0] as Extract<AdminFrame, { t: 'snapshot' }>).room;
	expect(room.hidden).toMatchObject([{ checkId: 'space', byName: 'Sam', role: 'admin' }]);
});
