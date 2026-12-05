// ENC-API-092 (D-45): the admin channel. A snapshot on hello, the parts that changed each 250 ms window, nothing
// when nothing did, 4401 when the session ends; and Needs you in A-06's order, from the room's own check facts.
import { test, expect } from 'bun:test';
import {
	DEFAULT_MODEL_PROFILE,
	type AdminDelta,
	type AdminFrame,
	type AdminSnapshot,
	type Check,
	type NeedsYouItem
} from '$lib/contract';
import type { EncoreApp } from '$lib/server/app';
import { needsYouOf } from '$lib/server/admin/snapshot';
import { ADMIN_WINDOW_MS, adminDeltas, createAdminChannel, seenOf } from '$lib/server/ws/admin';
import { cookieOf } from '$lib/server/admin/session';
import { migratedDb } from '$lib/server/db/test-db';
import type { Ws } from '$lib/server/ws/socket-data';

const T0 = 1_700_000_000_000;
const KEY = 'live-key';

function harness() {
	let now = T0;
	let keyAlive = true;
	let checks: Check[] = [];
	const app = {
		db: migratedDb(),
		now: () => now,
		activeRoomId: 'r1',
		hostKey: { isHost: (t?: string | null) => keyAlive && t === KEY, until: () => T0 + 3_600_000 },
		people: { adminName: () => 'Sam', byDevice: () => null, loginOf: () => null },
		jobs: { listByStatus: () => [] },
		savedWorkers: { all: () => [] },
		workers: { get: () => null },
		workerHub: { workers: () => [], held: () => false },
		settings: {
			getJobSettings: () => ({}),
			getProfile: () => DEFAULT_MODEL_PROFILE,
			getGlobal: () => ({ maxPhones: 20 }),
			getRoom: () => ({ presenceGraceMinutes: 10 })
		},
		checks: { list: () => checks },
		rooms: { byId: () => ({ id: 'r1', code: 'ABCD', createdAt: T0 }), host: () => null },
		singers: { byId: () => null, listPublic: () => [] },
		presence: { online: () => [], stateOf: () => 'gone' },
		state: { entries: [] },
		mediaById: new Map()
	} as unknown as EncoreApp;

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

test('cookieOf reads one cookie by name and nothing else', () => {
	expect(cookieOf('a=1; encore_admin=tok=x; b=2', 'encore_admin')).toBe('tok=x');
	expect(cookieOf('xencore_admin=1', 'encore_admin')).toBeUndefined();
	expect(cookieOf(null, 'encore_admin')).toBeUndefined();
});
