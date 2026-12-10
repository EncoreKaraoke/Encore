import '../party/svelte-module';
import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import type { AdminDelta, AdminFrame, AdminSnapshot, TvExtraState, Worker } from '$lib/contract';
import type { PartySocket } from '$lib/party/client';
import { t } from '$lib/copy/en-admin';
import { isStateName } from '$lib/server/dev/fixture-registry';

// ENC-ADMA-002 (00-shell §4, ADM-SH-07 / ADM-SH-18 to ADM-SH-21): AdminStore fed by the admin channel through
// PartyClient and the coalescer, its offline banner and the one way a mutating control is disabled; the `?state=`
// fixtures (GAP-A10). Fake timers drive the coalescer, the backoff and the banner alike.

const { AdminStore } = await import('$lib/admin/store.svelte');
const { openAdmin, closeAdmin } = await import('$lib/admin/channel');
const { ADMIN_STATES, adminFixture } = await import('$lib/admin/fixtures');
const { SHOW_AFTER_MS, CONNECTED_MS } = await import('$lib/party/connection-banner.svelte');
const { ADMIN_COALESCE_MS } = await import('$lib/admin/coalesce');

class FakeSocket implements PartySocket {
	sent: unknown[] = [];
	readyState = 0;
	onopen: (() => void) | null = null;
	onclose: ((ev?: { code?: number }) => void) | null = null;
	onmessage: ((ev: { data: string }) => void) | null = null;
	constructor(readonly url: string) {}
	send(data: string) {
		this.sent.push(JSON.parse(data));
	}
	close() {}
	open() {
		this.readyState = 1;
		this.onopen?.();
	}
	frame(f: AdminFrame) {
		this.onmessage?.({ data: JSON.stringify(f) });
	}
	drop(code?: number) {
		this.readyState = 3;
		this.onclose?.({ code });
	}
}

const T0 = Date.parse('2026-12-05T21:00:00.000Z');
const EPOCH = 'boot-1';
const SNAP: AdminSnapshot = adminFixture([], T0);

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
	closeAdmin();
	jest.useRealTimers();
});

/** The page's channel on a scripted socket; `applies` counts the store's delta batches. */
async function setup() {
	const store = new AdminStore();
	const sockets: FakeSocket[] = [];
	const applies: AdminDelta[][] = [];
	const applyDeltas = store.applyDeltas.bind(store);
	store.applyDeltas = (b) => (applies.push([...b]), applyDeltas(b));
	let expired = 0;
	await openAdmin({
		store,
		onExpired: () => expired++,
		client: {
			connect: (url) => {
				const s = new FakeSocket(url);
				sockets.push(s);
				return s;
			},
			bindLifecycle: false,
			isVisible: () => true,
			random: () => 0.5 // no jitter
		}
	});
	const last = () => sockets.at(-1)!;
	const online = (rev = 1, room = SNAP) => {
		last().open();
		last().frame({ t: 'snapshot', epoch: EPOCH, rev, room });
	};
	return { store, sockets, last, online, applies, expired: () => expired };
}

const delta = (from: number, d: AdminDelta[], epoch = EPOCH): AdminFrame => ({ t: 'delta', epoch, from, rev: from, d });
const worker = (id: string, over: Partial<Worker> = {}): Worker => ({ ...SNAP.workers[0]!, id, name: id, ...over });

test('ADM-SH-18: /ws?role=admin, a bare hello, then the snapshot fills the store', async () => {
	const { store, last, online } = await setup();
	expect(last().url).toBe('/ws?role=admin');
	expect(store.ready).toBe(false);
	online(4);
	expect(last().sent[0]).toEqual({ t: 'hello' });
	expect(store.connection).toBe('online');
	expect(store.rev).toBe(4);
	expect(store.ready).toBe(true);
	expect(store.workerList.map((w) => w.id)).toEqual(['stage-gpu', 'kitchen-laptop', 'old-mini']);
	expect(store.box?.adminName).toBe('Ruth');
	expect(store.needsYou.map((i) => i.id)).toEqual(['worker-offline-old-mini']);
	expect(store.queue.running.map((j) => j.title)).toEqual(["Livin' on a Prayer"]);
});

const GLOW_ON: TvExtraState = { key: 'glow-flicker', enabled: true, status: 'on' };

test('ADM-SH-18: every admin delta applies; a worker row keeps its identity; patches touch only their fields', async () => {
	const { store, last, online } = await setup();
	online(1);
	const gpu = store.workers.get('stage-gpu')!;
	last().frame(
		delta(2, [
			{ type: 'admin.worker', worker: { ...SNAP.workers[0]!, status: 'idle' } },
			{ type: 'admin.worker', worker: worker('attic') },
			{ type: 'admin.worker-remove', id: 'old-mini' },
			{ type: 'admin.queue', queue: { running: [], waiting: [] } },
			{ type: 'admin.needs-you', items: [] },
			{ type: 'admin.test', testId: 'x', step: { job: 'stems', state: 'running' } },
			{ type: 'admin.tv-extras', defs: [], state: [GLOW_ON], screens: [], connected: 1 },
			{ type: 'admin.patch', patch: { openReports: 3, blocked: ['align'] } }
		])
	);
	jest.advanceTimersByTime(ADMIN_COALESCE_MS);
	expect(store.rev).toBe(2);
	expect(store.workers.get('stage-gpu')).toBe(gpu);
	expect(gpu.status).toBe('idle');
	expect(store.workerList.map((w) => w.id)).toEqual(['stage-gpu', 'kitchen-laptop', 'attic']);
	expect(store.queue).toEqual({ running: [], waiting: [] });
	expect(store.needsYou).toEqual([]);
	expect(store.tests.get('x')).toEqual({ stems: { job: 'stems', state: 'running' } });
	expect(store.tvExtras).toEqual({ defs: [], state: [GLOW_ON], screens: [], connected: 1 });
	expect([store.openReports, store.blocked, store.box?.adminName]).toEqual([3, ['align'], 'Ruth']);
	// A later snapshot is whole: the worker the delta added and the server no longer has goes.
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 3, room: SNAP });
	expect(store.workerList.map((w) => w.id)).toEqual(['stage-gpu', 'kitchen-laptop', 'old-mini']);
	expect(store.workers.get('stage-gpu')).toBe(gpu);
});

test('ENC-ADMA-002 AC2: deltas apply at most 4 times a second; a burst coalesces and the last value wins', async () => {
	const { store, last, online, applies } = await setup();
	online(0);
	// 40 frames over one second, one every 25 ms, each moving the same fields.
	for (let i = 1; i <= 40; i++) {
		last().frame(
			delta(i, [
				{ type: 'admin.patch', patch: { openReports: i } },
				{ type: 'admin.worker', worker: { ...SNAP.workers[1]!, differs: i } }
			])
		);
		jest.advanceTimersByTime(25);
	}
	expect(applies.length).toBeLessThanOrEqual(4);
	jest.advanceTimersByTime(ADMIN_COALESCE_MS);
	expect(applies.length).toBeLessThanOrEqual(5);
	expect(store.openReports).toBe(40);
	expect(store.workers.get('kitchen-laptop')!.differs).toBe(40);
	expect(store.rev).toBe(40);
	// Each batch carries one delta per thing: the patch and the worker, never 40 of either.
	for (const b of applies) expect(b.length).toBeLessThanOrEqual(2);
});

test('AR-20: a skipped rev or a new epoch asks for a resync, drops what waited, and the snapshot replaces it', async () => {
	const { store, last, online } = await setup();
	online(5);
	last().frame(delta(6, [{ type: 'admin.patch', patch: { openReports: 1 } }]));
	// Rev 7 never came.
	last().frame(delta(8, [{ type: 'admin.patch', patch: { openReports: 9 } }]));
	expect(last().sent.at(-1)).toEqual({ t: 'resync' });
	jest.advanceTimersByTime(ADMIN_COALESCE_MS);
	// The queued rev 6 was dropped with the gap: the resync's snapshot holds it.
	expect(store.openReports).toBe(SNAP.openReports);
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 8, room: { ...SNAP, openReports: 2 } });
	expect([store.openReports, store.rev]).toEqual([2, 8]);
	last().frame(delta(9, [{ type: 'admin.patch', patch: { openReports: 4 } }], 'boot-2'));
	expect(last().sent.filter((f) => (f as { t: string }).t === 'resync')).toHaveLength(2);
});

test('AR-25: a drop redials with backoff and says hello with its epoch and rev; the server answers with a snapshot', async () => {
	const { store, sockets, last, online } = await setup();
	online(3);
	last().drop(1006);
	expect(store.connection).toBe('reconnecting');
	jest.advanceTimersByTime(499);
	expect(sockets).toHaveLength(1);
	jest.advanceTimersByTime(1);
	expect(sockets).toHaveLength(2);
	last().open();
	expect(last().sent[0]).toEqual({ t: 'hello', epoch: EPOCH, rev: 3 });
	expect(store.connection).toBe('online');
});

test('ADM-SH-13: a 4401 close is terminal: expired once, no redial, no banner', async () => {
	const { store, sockets, last, online, expired } = await setup();
	online(1);
	last().drop(4401);
	expect(store.connection).toBe('expired');
	expect(store.expired).toBe(true);
	expect(expired()).toBe(1);
	jest.advanceTimersByTime(60_000);
	expect(sockets).toHaveLength(1);
	expect(store.banner).toBe('none');
});

test('ADM-SH-07: the banner shows only after 3 s offline; mutating controls are off with the reason; back online is "Connected again" for 2 s', async () => {
	const { store, sockets, last, online } = await setup();
	online(1);
	const own = { disabled: true, disabledReason: 'Nothing to save' };
	expect(store.mutating()).toEqual({ disabled: false });
	expect(store.mutating(own)).toEqual(own);

	last().drop(1006);
	// The redials keep failing: the box is gone.
	jest.advanceTimersByTime(SHOW_AFTER_MS - 1);
	expect(store.banner).toBe('none');
	expect(store.offline).toBe(false);
	expect(store.mutating()).toEqual({ disabled: false });
	jest.advanceTimersByTime(1);
	expect(store.banner).toBe('offline');
	expect(store.offReason).toBe(t.admin.conn.disabled);
	expect(store.mutating()).toEqual({
		disabled: true,
		disabledReason: 'Reconnecting…'
	});
	// Offline is the reason shown, whatever the control's own.
	expect(store.mutating(own)).toEqual({ disabled: true, disabledReason: t.admin.conn.disabled });
	// Reads already on screen stay.
	expect(store.workerList).toHaveLength(3);

	jest.advanceTimersByTime(10_000);
	// The box answers the next dial: a dial that hangs is given up at 5 s (#5269), so the one open now may be gone.
	const dials = sockets.length;
	while (sockets.length === dials) jest.advanceTimersByTime(100);
	online(2, { ...SNAP, openReports: 1 });
	expect(store.banner).toBe('back');
	expect(store.openReports).toBe(1);
	expect(store.mutating()).toEqual({ disabled: false });
	jest.advanceTimersByTime(CONNECTED_MS - 1);
	expect(store.banner).toBe('back');
	jest.advanceTimersByTime(1);
	expect(store.banner).toBe('none');
});

test('ADM-SH-07: a blip under 3 s shows nothing and turns nothing off', async () => {
	const { store, last, online } = await setup();
	online(1);
	last().drop(1006);
	jest.advanceTimersByTime(500);
	online(1);
	jest.advanceTimersByTime(SHOW_AFTER_MS * 2);
	expect(store.banner).toBe('none');
	expect(store.mutating().disabled).toBe(false);
});

test('ADM-SH-07: a box that never answers still shows the banner after 3 s', async () => {
	const { store } = await setup();
	jest.advanceTimersByTime(SHOW_AFTER_MS);
	expect(store.banner).toBe('offline');
});

const expectState: Record<(typeof ADMIN_STATES)[number], (s: InstanceType<typeof AdminStore>) => void> = {
	first: (s) => {
		expect(s.workerList).toEqual([]);
		expect(s.needsYou.map((i) => i.kind)).toEqual(['no-worker']);
		expect(s.blocked).toEqual(['fetch', 'stems', 'align']);
	},
	offline: (s) => {
		expect(s.workers.get('stage-gpu')!.status).toBe('offline');
		expect(s.needsYou.filter((i) => i.kind === 'worker-offline').map((i) => i.id)).toEqual([
			'worker-offline-stage-gpu',
			'worker-offline-old-mini'
		]);
		expect(s.queue.waiting.map((j) => j.why)).toEqual(['busy']);
	},
	missing: (s) => expect(s.needsYou.map((i) => i.kind)).toContain('model-missing'),
	testfail: (s) => expect(s.workers.get('stage-gpu')!.lastTest).toMatchObject({ ok: false, failedJob: 'stems' }),
	storagelow: (s) => {
		expect(s.storage).toMatchObject({ low: true, freeGb: 1.9 });
		expect(s.needsYou.map((i) => i.kind)).toContain('storage-low');
	},
	plainhttp: (s) => {
		expect(s.box).toMatchObject({ https: false, joinUrl: 'http://192.168.1.20:3000' });
		expect(s.needsYou.map((i) => i.kind)).toContain('plain-http');
	},
	hidden: (s) => {
		expect(s.hidden.map((h) => [h.checkId, h.role, h.byName])).toEqual([['space', 'admin', 'Ruth']]);
		expect(s.storage?.low).toBe(true);
	},
	asked: (s) => expect(s.needsYou.at(-1)).toMatchObject({ kind: 'ask', checkId: 'make' }),
	expired: (s) => {
		expect(s.connection).toBe('expired');
		expect(Date.parse(s.session!.until)).toBeLessThan(Date.now());
	},
	nolog: (s) => expect(s.needsYou.map((i) => i.id)).toEqual(['worker-offline-old-mini']),
	outdated: (s) => expect(s.workers.get('kitchen-laptop')!.outdated).toBe(true)
};

test('00-shell §7 (GAP-A10): each `?state=` name loads its fixture, dials nothing, and the fixture door accepts it', async () => {
	for (const name of ADMIN_STATES) {
		const store = new AdminStore();
		let expired = 0;
		const client = await openAdmin({
			store,
			fixtures: true,
			search: new URLSearchParams(`at=theo&state=${name}`),
			onExpired: () => expired++,
			client: {
				connect: () => {
					throw new Error('a fixture dials nothing');
				}
			}
		});
		expect(client).toBeNull();
		expect(store.ready).toBe(true);
		expect(store.connection).toBe(name === 'expired' ? 'expired' : 'online');
		expect(expired).toBe(name === 'expired' ? 1 : 0);
		expectState[name](store);
		expect(isStateName(name)).toBe(true);
	}
});

test('00-shell §7: states combine comma-separated, and a party-only `?state=` leaves the channel live', async () => {
	const store = new AdminStore();
	await openAdmin({ store, fixtures: true, search: new URLSearchParams('state=offline,storagelow') });
	expectState.offline(store);
	expectState.storagelow(store);
	expect(store.needsYou.map((i) => i.kind)).toEqual(['worker-offline', 'worker-offline', 'storage-low']);

	const live = new AdminStore();
	const sockets: string[] = [];
	const client = await openAdmin({
		store: live,
		fixtures: true,
		search: new URLSearchParams('state=loading'),
		client: { connect: (url) => (sockets.push(url), new FakeSocket(url)), bindLifecycle: false }
	});
	expect(client).not.toBeNull();
	expect(sockets).toEqual(['/ws?role=admin']);
});

test('00-shell §7: an `?at=` with no admin state is the default box (three workers), and dials nothing', async () => {
	const store = new AdminStore();
	const client = await openAdmin({
		store,
		fixtures: true,
		search: new URLSearchParams('at=theo'),
		client: {
			connect: () => {
				throw new Error('a fixture dials nothing');
			}
		}
	});
	expect(client).toBeNull();
	expect(store.workerList.map((w) => w.id)).toEqual(['stage-gpu', 'kitchen-laptop', 'old-mini']);
	expect(store.box?.workerTokenTail).toBe('7f3a');
});

test('#4893: the page load seed is the store before the socket says hello; a store already read keeps its own', async () => {
	const store = new AdminStore();
	await openAdmin({ store, seed: SNAP, client: { connect: (url) => new FakeSocket(url), bindLifecycle: false } });
	expect(store.ready).toBe(true);
	expect(store.workerList.map((w) => w.id)).toEqual(SNAP.workers.map((w) => w.id));
	closeAdmin();

	const read = new AdminStore();
	read.applySnapshot({ ...SNAP, workers: [] });
	await openAdmin({ store: read, seed: SNAP, client: { connect: (url) => new FakeSocket(url), bindLifecycle: false } });
	expect(read.workerList).toEqual([]);
});
