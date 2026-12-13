import './svelte-module';
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { Delta, RoomSnapshot, ServerFrame } from '$lib/party/types';
import type { ChannelOptions, PartyClientOptions, PartySocket, PhoneOptions } from '$lib/party/client';
import { LEFT_CLOSE_CODE, TV_RESCREEN_CLOSE_CODE } from '$lib/contract';
import { ADMIN_REFUSED_CLOSE_CODE } from '$lib/contract/socket';
import { tvScreenId } from '$lib/tv/screen-id';
import { at } from '$test';

// ENC-ST-004 (AR-18, AR-20, AR-25, AR-26): PartyClient against a scripted socket and a manual clock.

const { PartyStore } = await import('$lib/party/store.svelte');
const { PartyClient, BACKOFF_MS, DIAL_TIMEOUT_MS, FULL_RETRY_MS, HEARTBEAT_MS, LIVENESS_MS, openParty } =
	await import('$lib/party/client');

/** A channel of any role on a party store: what these tests read of an admin's store, a party store has too. */
function onParty(
	role: PartyClientOptions['role'],
	store: InstanceType<typeof PartyStore>,
	o: ChannelOptions
): PartyClientOptions {
	if (role === 'admin') return { ...o, role, store: store as never };
	return role === 'tv' ? { ...o, role, store } : { ...o, role, store };
}

const snap = (m: string): RoomSnapshot =>
	JSON.parse(readFileSync(at(`tests/fixtures/party/${m}.json`), 'utf8')).snapshot;

class FakeSocket implements PartySocket {
	sent: unknown[] = [];
	closed = false;
	readyState = 0;
	onopen: (() => void) | null = null;
	onclose: ((ev?: { code?: number }) => void) | null = null;
	onmessage: ((ev: { data: string }) => void) | null = null;
	constructor(readonly url: string) {}
	send(data: string) {
		this.sent.push(JSON.parse(data));
	}
	close() {
		this.closed = true;
	}
	open() {
		this.readyState = 1;
		this.onopen?.();
	}
	frame(f: ServerFrame) {
		this.onmessage?.({ data: JSON.stringify(f) });
	}
	drop(code?: number) {
		this.readyState = 3;
		this.onclose?.({ code });
	}
}

/** A clock that only moves when the test says so. */
function clock() {
	let now = 0;
	let seq = 0;
	const timers = new Map<number, { at: number; fn: () => void }>();
	return {
		set: (fn: () => void, ms: number) => (timers.set(++seq, { at: now + ms, fn }), seq),
		clear: (id: unknown) => void timers.delete(id as number),
		advance(ms: number) {
			const until = now + ms;
			for (;;) {
				const next = [...timers.entries()].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
				if (!next) break;
				timers.delete(next[0]);
				now = next[1].at;
				next[1].fn();
			}
			now = until;
		},
		/** The delay of the one pending timer due soonest. */
		nextIn: () => Math.min(...[...timers.values()].map((t) => t.at - now))
	};
}

function setup(
	o: {
		online?: () => boolean;
		coalesce?: PhoneOptions['coalesce'];
		onSnapshot?: () => void;
		onBuild?: (build: string) => void;
		onNotice?: ConstructorParameters<typeof PartyClient>[0]['onNotice'];
		onDrop?: () => void;
		keepClock?: boolean;
	} = {}
) {
	const store = new PartyStore();
	const sockets: FakeSocket[] = [];
	const c = clock();
	const youUp: string[] = [];
	const removed: unknown[] = [];
	const client = new PartyClient({
		role: 'phone',
		store,
		connect: (url) => {
			const s = new FakeSocket(url);
			sockets.push(s);
			return s;
		},
		coalesce: o.coalesce,
		onSnapshot: o.onSnapshot,
		onBuild: o.onBuild,
		onNotice: o.onNotice,
		onDrop: o.onDrop,
		keepClock: o.keepClock,
		onYouUp: (id) => youUp.push(id),
		onRemovedYou: (by) => removed.push(by),
		bindLifecycle: false,
		isVisible: () => true,
		isOnline: o.online ?? (() => true),
		random: () => 0.5, // no jitter: 0.8 + 0.4 * 0.5 = 1
		setTimeoutFn: c.set,
		clearTimeoutFn: c.clear
	});
	const last = () => sockets.at(-1)!;
	return { store, sockets, c, client, youUp, removed, last };
}

const S = snap('arrive');
const EPOCH = 'e1';
const delta = (from: number, rev: number, d: Delta[], epoch = EPOCH): ServerFrame => ({
	t: 'delta',
	epoch,
	from,
	rev,
	d
});
const playback = (now: RoomSnapshot['now']): Delta => ({ type: 'playback', now });

test('AR-18/AR-20: a relative /ws URL for the page channel, a bare hello first, then the snapshot is applied', () => {
	const { client, last, store } = setup();
	client.open();
	// The phone says its zone, for night phases when the box has no TZ (#2346).
	expect(last().url).toBe(`/ws?role=phone&tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`);
	expect(store.connection).toBe('connecting');
	last().open();
	// D-37: the phone shows Start, so its songs may wait in their intro for it.
	expect(last().sent[0]).toEqual({ t: 'hello', start: true });
	expect(store.connection).toBe('online');
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 7, room: S });
	expect(store.rev).toBe(7);
	expect(store.lineOrder).toEqual(S.turns.map((t) => t.id));
});

test('AR-23: onSnapshot runs after each snapshot is applied, so the offline queue replays on the fresh state', () => {
	const seen: number[] = [];
	const { client, last, store } = setup({ onSnapshot: () => seen.push(store.rev) });
	client.open();
	last().open();
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 7, room: S });
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 9, room: S });
	expect(seen).toEqual([7, 9]);
});

test('#4133: onBuild hears the build each snapshot names, and nothing from one that names none', () => {
	const builds: string[] = [];
	const { client, last } = setup({ onBuild: (b) => builds.push(b) });
	client.open();
	last().open();
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 7, room: S });
	last().frame({ t: 'snapshot', epoch: 'e2', rev: 1, room: S, build: '1765300000000' });
	expect(builds).toEqual(['1765300000000']);
});

test('01 §7.1 ?offline=1: holdOffline keeps the page offline while the snapshot still lands; a terminal close wins', () => {
	const store = new PartyStore();
	const c = clock();
	const sockets: FakeSocket[] = [];
	const client = new PartyClient({
		role: 'phone',
		store,
		holdOffline: true,
		connect: (u) => (sockets.push(new FakeSocket(u)), sockets.at(-1)!),
		bindLifecycle: false,
		setTimeoutFn: c.set,
		clearTimeoutFn: c.clear
	});
	client.open();
	sockets[0]!.open();
	expect(store.connection).toBe('offline');
	sockets[0]!.frame({ t: 'snapshot', epoch: EPOCH, rev: 4, room: S });
	expect(store.rev).toBe(4);
	sockets[0]!.drop();
	expect(store.connection).toBe('offline');
	c.advance(c.nextIn());
	sockets[1]!.drop(LEFT_CLOSE_CODE);
	expect(store.connection).toBe('left');
});

test('AR-20: a skipped rev triggers one resync, and the next snapshot replaces the state', () => {
	const { client, last, store } = setup();
	client.open();
	last().open();
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 7, room: S });
	last().frame(delta(8, 8, [{ type: 'tv.status', status: 'reconnecting' }]));
	expect(store.tv).toBe('reconnecting');
	// rev 9 never came: 10 cannot be applied on top of 8.
	last().frame(delta(10, 10, [{ type: 'tv.status', status: 'ok' }]));
	last().frame(delta(11, 11, [{ type: 'tv.status', status: 'ok' }]));
	expect(last().sent.filter((f) => (f as { t: string }).t === 'resync')).toEqual([{ t: 'resync' }]);
	expect(store.tv).toBe('reconnecting');
	expect(store.rev).toBe(8);
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 11, room: S });
	expect(store.rev).toBe(11);
	expect(store.tv).toBe(S.tv.status);
	// Patching forward works again after the snapshot.
	last().frame(delta(12, 12, [{ type: 'tv.status', status: 'none' }]));
	expect(store.tv).toBe('none');
});

test('AR-20: a new epoch is a resync too, and a repeated or older delta is ignored', () => {
	const { client, last, store } = setup();
	client.open();
	last().open();
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 3, room: S });
	last().frame(delta(3, 3, [{ type: 'tv.status', status: 'none' }]));
	expect(store.tv).toBe(S.tv.status);
	last().frame(delta(4, 4, [{ type: 'tv.status', status: 'none' }], 'e2'));
	expect(last().sent.at(-1)).toEqual({ t: 'resync' });
	expect(store.tv).toBe(S.tv.status);
});

test('TVS-34: resync asks for a snapshot, drops deltas until it lands, then patches on; offline it redials', () => {
	const { client, last, store, sockets } = setup();
	client.open();
	last().open();
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 3, room: S });
	client.resync();
	expect(last().sent.at(-1)).toEqual({ t: 'resync' });
	// A delta before the snapshot is not applied on top of what the page held.
	last().frame(delta(4, 4, [{ type: 'tv.status', status: 'none' }]));
	expect(store.tv).toBe(S.tv.status);
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 4, room: S });
	last().frame(delta(5, 5, [{ type: 'tv.status', status: 'none' }]));
	expect(store.tv).toBe('none');
	// With no open socket, resync dials again, and that socket's snapshot is the re-sync.
	last().drop();
	const before = sockets.length;
	client.resync();
	expect(sockets.length).toBe(before + 1);
});

test('#4813: resync while the socket is connecting keeps that dial, and its hello asks for the room whole', () => {
	let drops = 0;
	const { client, last, sockets, c } = setup({ onDrop: () => drops++ });
	client.open();
	last().open();
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 3, room: S });
	// A backoff dial in flight, as TV-43's wake finds it.
	last().drop();
	c.advance(c.nextIn());
	expect(drops).toBe(1);
	const dialing = last();
	client.resync();
	expect(sockets.length).toBe(2);
	expect(dialing.closed).toBe(false);
	expect(drops).toBe(1);
	dialing.open();
	expect(dialing.sent[0]).toEqual({ t: 'hello', start: true });
	// Asked once: the next open says hello with what it holds again.
	dialing.frame({ t: 'snapshot', epoch: EPOCH, rev: 3, room: S });
	dialing.drop();
	c.advance(c.nextIn());
	last().open();
	expect(last().sent[0]).toMatchObject({ t: 'hello', epoch: EPOCH, rev: 3 });
});

test('AR-25: offline then online reconnects within the backoff, says hello with epoch and rev, and applies the missed deltas', () => {
	let online = true;
	const { client, last, store, c, sockets } = setup({ online: () => online });
	client.open();
	last().open();
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 5, room: S });
	online = false;
	last().drop();
	expect(store.connection).toBe('offline');
	// 0.5 s, then 1 s, 2 s, 4 s, then 8 s forever.
	const seen: number[] = [];
	for (let i = 0; i < 6; i++) {
		seen.push(c.nextIn());
		c.advance(c.nextIn());
		last().drop();
	}
	expect(seen).toEqual([...BACKOFF_MS, 8000]);
	online = true;
	c.advance(c.nextIn());
	const back = last();
	back.open();
	expect(back.sent[0]).toEqual({ t: 'hello', epoch: EPOCH, rev: 5, start: true, viewer: S.me.singerId });
	expect(store.connection).toBe('online');
	// The server replays what was missed.
	back.frame(delta(6, 7, [{ type: 'tv.status', status: 'none' }, playback(null)]));
	expect(store.rev).toBe(7);
	expect(store.tv).toBe('none');
	expect(store.now).toBeNull();
	expect(sockets.length).toBe(8);
});

test("#5205: a phone back from a drop is catching up until the hello's answer is applied, a replay or nothing missed", () => {
	const { client, last, store, c } = setup();
	client.open();
	last().open();
	// A page's first socket has nothing to catch up: its snapshot is the room.
	expect(store.catchingUp).toBe(false);
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 5, room: S });
	last().drop();
	c.advance(c.nextIn());
	last().open();
	// Online, but the screen still shows the room from before the drop: S-01 waits.
	expect(store.connection).toBe('online');
	expect(store.catchingUp).toBe(true);
	last().frame(delta(6, 8, [{ type: 'tv.status', status: 'none' }, playback(null)]));
	expect(store.catchingUp).toBe(false);
	expect(store.rev).toBe(8);
	// Nothing missed: the server's empty delta at the rev held says so.
	last().drop();
	c.advance(c.nextIn());
	last().open();
	expect(store.catchingUp).toBe(true);
	last().frame(delta(8, 8, []));
	expect(store.catchingUp).toBe(false);
	expect(store.rev).toBe(8);
});

test('onDrop runs once per dropped socket, a silent one included, so ops sent on it stop waiting for an answer', () => {
	let drops = 0;
	const { client, last, c } = setup({ onDrop: () => drops++ });
	client.open();
	last().open();
	last().drop();
	expect(drops).toBe(1);
	// The redial, opened inside its dial watchdog (#3970).
	c.advance(c.nextIn());
	last().open();
	// An hb with no answer is a drop too (AR-26).
	c.advance(LIVENESS_MS);
	expect(drops).toBe(2);
	// The page closing it is not. (The redial, then open it before its dial watchdog, #3970.)
	c.advance(c.nextIn());
	last().open();
	client.close();
	expect(drops).toBe(2);
});

test('AR-25: the jitter is ±20 % around each step', () => {
	for (const [r, want] of [
		[0, 400],
		[1, 600]
	] as const) {
		const store = new PartyStore();
		const c = clock();
		const socks: FakeSocket[] = [];
		const client = new PartyClient({
			role: 'phone',
			store,
			connect: (u) => (socks.push(new FakeSocket(u)), socks.at(-1)!),
			bindLifecycle: false,
			random: () => r,
			setTimeoutFn: c.set,
			clearTimeoutFn: c.clear
		});
		client.open();
		socks.at(-1)!.drop();
		expect(c.nextIn()).toBeCloseTo(want, 6);
	}
});

test('AR-25a: reconnectNow drops the pending try, resets the backoff and dials at once', () => {
	const { client, last, c, sockets, store } = setup();
	client.open();
	last().drop();
	c.advance(c.nextIn());
	last().drop();
	c.advance(c.nextIn());
	last().drop();
	expect(c.nextIn()).toBe(2000);
	const before = sockets.length;
	client.reconnectNow();
	expect(sockets.length).toBe(before + 1);
	last().drop();
	expect(c.nextIn()).toBe(500);
	expect(store.connection).toBe('reconnecting');
});

test('AR-25a: reconnectNow on a socket that looks open but is dead is a drop too, so what was sent on it settles', () => {
	const seen: string[] = [];
	const s = setup({ onDrop: () => void seen.push(s.store.connection) });
	s.client.open();
	s.last().open();
	s.client.reconnectNow();
	// Once, and with the page already reconnecting, so your own ops it keeps wait for the next open.
	expect(seen).toEqual(['reconnecting']);
});

for (const role of ['phone', 'tv', 'admin'] as const)
	test(`#3970 (${role}): a dial still connecting at DIAL_TIMEOUT_MS is dropped once and the backoff dials again`, () => {
		const c = clock();
		const sockets: FakeSocket[] = [];
		let drops = 0;
		const client = new PartyClient(
			onParty(role, new PartyStore(), {
				connect: (url) => (sockets.push(new FakeSocket(url)), sockets.at(-1)!),
				onDrop: () => drops++,
				bindLifecycle: false,
				isVisible: () => true,
				isOnline: () => true,
				random: () => 0.5,
				setTimeoutFn: c.set,
				clearTimeoutFn: c.clear
			})
		);
		client.open();
		const stuck = sockets[0]!;
		c.advance(DIAL_TIMEOUT_MS - 1);
		expect([drops, stuck.closed]).toEqual([0, false]);
		c.advance(1);
		expect([drops, stuck.closed, stuck.onopen, stuck.onclose]).toEqual([1, true, null, null]);
		// The first backoff step, then a fresh dial.
		expect(c.nextIn()).toBe(BACKOFF_MS[0]);
		c.advance(BACKOFF_MS[0]!);
		expect(sockets).toHaveLength(2);
		client.close();
	});

function adminDoor(doorRefused: () => Promise<boolean>) {
	const c = clock();
	const sockets: FakeSocket[] = [];
	const store = new PartyStore();
	const ended: string[] = [];
	const client = new PartyClient({
		role: 'admin',
		store: store as never,
		connect: (url) => (sockets.push(new FakeSocket(url)), sockets.at(-1)!),
		doorRefused,
		onTerminal: (why) => void ended.push(why),
		bindLifecycle: false,
		isVisible: () => true,
		isOnline: () => true,
		random: () => 0.5,
		setTimeoutFn: c.set,
		clearTimeoutFn: c.clear
	});
	client.open();
	return { c, sockets, store, ended, client };
}

for (const refused of [true, false])
	test(`#5049: an admin dial closed before it opens asks the door; ${refused ? 'refused ends it expired' : 'not, the backoff goes on'}`, async () => {
		let asked = 0;
		const { c, sockets, store, ended, client } = adminDoor(async () => (asked++, refused));
		// The upgrade's plain 401: the browser sees only a 1006 close.
		sockets[0]!.drop(1006);
		expect(store.connection).toBe('reconnecting');
		await Promise.resolve();
		await Promise.resolve();
		expect(asked).toBe(1);
		expect(store.connection).toBe(refused ? 'expired' : 'reconnecting');
		expect(ended).toEqual(refused ? ['expired'] : []);
		c.advance(BACKOFF_MS[0]! * 2);
		expect(sockets).toHaveLength(refused ? 1 : 2);
		client.close();
	});

test('#5049: an admin socket that opened and then dropped does not ask the door', () => {
	let asked = 0;
	const { sockets, client } = adminDoor(async () => (asked++, true));
	sockets[0]!.open();
	sockets[0]!.drop(1006);
	expect(asked).toBe(0);
	client.close();
});

test('#5049: with core down, the door is asked on a run’s first failed dial and then every 4th, not on each', async () => {
	const asked: number[] = [];
	const { c, sockets, client } = adminDoor(async () => (asked.push(sockets.length), false));
	for (let dial = 1; dial <= 8; dial++) {
		sockets.at(-1)!.drop(1006);
		await Promise.resolve();
		// To the redial, not past it: a dial left hanging is dropped by its own 5 s watchdog (#5269).
		c.advance(c.nextIn());
	}
	expect(sockets).toHaveLength(9);
	expect(asked).toEqual([1, 4, 8]);
	client.close();
});

test('#3970: a dial that opens in time is never dropped by its watchdog', () => {
	let drops = 0;
	const { client, last, c } = setup({ onDrop: () => drops++ });
	client.open();
	c.advance(DIAL_TIMEOUT_MS - 1);
	last().open();
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 1, room: S });
	// Answer every hb so the liveness watch never fires either.
	for (let i = 0; i < 3; i++) {
		c.advance(HEARTBEAT_MS / 2);
		last().frame({ t: 'hb' } as ServerFrame);
	}
	expect(drops).toBe(0);
	expect(last().closed).toBe(false);
});

test('#3970: a dial that closes first is one drop, not a second one from its watchdog', () => {
	let drops = 0;
	const { client, last, c, sockets } = setup({ onDrop: () => drops++ });
	client.open();
	last().drop();
	expect(drops).toBe(1);
	// Past where the first dial's watchdog would have fired: only the backoff's redial happened.
	c.advance(BACKOFF_MS[0]! + 1);
	expect([drops, sockets.length]).toEqual([1, 2]);
});

test('#5269 (ruling a): every stuck dial waits 5 s, so a hanging dial keeps the 8 s cycle instead of growing to 30 s', () => {
	let drops = 0;
	const { client, c, sockets } = setup({ onDrop: () => drops++ });
	client.open();
	expect(DIAL_TIMEOUT_MS).toBeLessThan(BACKOFF_MS.at(-1)!);
	for (let i = 0; i < 8; i++) {
		expect(sockets).toHaveLength(i + 1);
		c.advance(DIAL_TIMEOUT_MS - 1);
		expect(drops, `dial ${i + 1} still waiting`).toBe(i);
		c.advance(1);
		expect(drops, `dial ${i + 1} dropped at ${DIAL_TIMEOUT_MS} ms`).toBe(i + 1);
		// At the slowest step, a cycle is the backoff (8 s ±20 %) plus the dial's 5 s at most.
		if (i >= BACKOFF_MS.length - 1) expect(c.nextIn()).toBeLessThanOrEqual(BACKOFF_MS.at(-1)! * 1.2);
		c.advance(c.nextIn()); // the backoff, then the next dial
	}
});

test("#3970: reconnectNow during a pending dial: the old dial's watchdog can't drop the new socket", () => {
	let drops = 0;
	const { client, last, c, sockets } = setup({ onDrop: () => drops++ });
	client.open();
	c.advance(DIAL_TIMEOUT_MS / 2);
	client.reconnectNow();
	expect(drops).toBe(1);
	const fresh = last();
	// The old dial's deadline passes; the new one is still inside its own.
	c.advance(DIAL_TIMEOUT_MS / 2 + 1);
	expect([drops, fresh.closed, sockets.length]).toEqual([1, false, 2]);
	c.advance(DIAL_TIMEOUT_MS / 2);
	expect([drops, fresh.closed]).toEqual([2, true]);
});

test("#3586: each hb answer times core's clock, and the store reads the playhead on it", () => {
	const { client, last, store } = setup();
	client.open();
	last().open();
	expect(store.clockOffsetMs).toBe(0);
	const hb = last().sent.find((f) => (f as { t: string }).t === 'hb') as { t0: number };
	// Core's clock 5 s ahead of this phone's.
	last().frame({ t: 'hb', t0: hb.t0, at: hb.t0 + 5_000 });
	expect(store.clockOffsetMs).toBeGreaterThan(4_900);
	expect(store.clockOffsetMs).toBeLessThanOrEqual(5_000);
	expect(store.serverNow() - Date.now()).toBeGreaterThan(4_900);
});

test("#3586: a fixture's pinned clock (keepClock) stays the page's: core's answers set no offset", () => {
	const { client, last, store } = setup({ keepClock: true });
	client.open();
	last().open();
	const hb = last().sent.find((f) => (f as { t: string }).t === 'hb') as { t0: number };
	last().frame({ t: 'hb', t0: hb.t0, at: hb.t0 + 5_000 });
	expect(store.clockOffsetMs).toBe(0);
});

test('AR-26: hb every 15 s while visible; an unanswered hb drops the socket into a reconnect', () => {
	const { client, last, c, store } = setup();
	client.open();
	last().open();
	const hbs = () => last().sent.filter((f) => (f as { t: string }).t === 'hb').length;
	expect(hbs()).toBe(1);
	last().frame({ t: 'hb' });
	c.advance(HEARTBEAT_MS);
	expect(hbs()).toBe(2);
	c.advance(LIVENESS_MS);
	expect(store.connection).toBe('reconnecting');
});

test('#4840: a box still starting is asked on a growing backoff, and its first snapshot starts the backoff over', () => {
	const { client, last, c } = setup();
	client.open();
	const waits: number[] = [];
	for (let i = 0; i < 6; i++) {
		last().open();
		last().frame({ t: 'error', code: 'starting' });
		waits.push(c.nextIn());
		c.advance(c.nextIn());
	}
	expect(waits).toEqual([...BACKOFF_MS, BACKOFF_MS.at(-1)!]);
	// Up at last: the room comes, and the next drop waits the first step again.
	last().open();
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 1, room: S });
	last().drop();
	expect(c.nextIn()).toBe(BACKOFF_MS[0]);
});

test('#4840: a socket that opens and drops before a word keeps backing off', () => {
	const { client, last, c } = setup();
	client.open();
	last().open();
	last().drop();
	expect(c.nextIn()).toBe(BACKOFF_MS[0]);
	c.advance(c.nextIn());
	last().open();
	last().drop();
	expect(c.nextIn()).toBe(BACKOFF_MS[1]);
});

test('S-09-AT-11 (#2539): a starting answer on hello marks the box starting and asks again on the backoff; a snapshot ends it', () => {
	const { client, last, c, sockets, store } = setup();
	client.open();
	last().open();
	last().frame({ t: 'error', code: 'starting' });
	expect(store.starting).toBe(true);
	expect(last().closed).toBe(true);
	// The redial waits AR-25's first step, as any drop does.
	expect(c.nextIn()).toBe(BACKOFF_MS[0]);
	c.advance(c.nextIn());
	expect(sockets.length).toBe(2);
	last().open();
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 1, room: S });
	expect(store.starting).toBe(false);
	expect(store.connection).toBe('online');
	// Any other error frame is the screens' own, not a starting box.
	last().frame({ t: 'error', code: 'internal' });
	expect(store.starting).toBe(false);
	expect(last().closed).toBe(false);
});

test('the connection state drives connection: online, reconnecting and offline', () => {
	let online = true;
	const { client, last, store, c } = setup({ online: () => online });
	const states: string[] = [store.connection];
	const note = () => states.at(-1) !== store.connection && states.push(store.connection);
	client.open();
	last().open();
	note();
	last().drop();
	note();
	online = false;
	c.advance(c.nextIn());
	last().drop();
	note();
	online = true;
	c.advance(c.nextIn());
	last().open();
	note();
	expect(states).toEqual(['connecting', 'online', 'reconnecting', 'offline', 'online']);
});

test('turn.you-up and room.removed-you are routed to the screens, and a notice to onNotice only (#3904)', () => {
	const heard: string[] = [];
	const { client, last, youUp, removed, store } = setup({ onNotice: (n) => heard.push(n.key) });
	client.open();
	last().open();
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 1, room: S });
	last().frame(
		delta(2, 3, [
			{ type: 'turn.you-up', turnId: 't-9' },
			{ type: 'room.removed-you', by: { singerId: 's-1' } }
		])
	);
	expect(youUp).toEqual(['t-9']);
	expect(removed).toEqual([{ singerId: 's-1' }]);
	const notice = { key: 'notice.skip', by: { singerId: 's-1' }, at: '2026-12-03T20:00:00Z' } as const;
	last().frame({ t: 'event', e: { kind: 'notice', notice } });
	expect(heard).toEqual(['notice.skip']);
	// The phone's toast is the screen's (onNotice); the store keeps no copy of it.
	expect('notices' in store).toBe(false);
});

test('#4628: the you-up a redial is sent as an event reaches onYouUp, once per turn whatever socket tells it', () => {
	const { client, last, youUp } = setup();
	client.open();
	last().open();
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 1, room: S });
	last().frame(delta(2, 2, [{ type: 'turn.you-up', turnId: 't-9' }]));
	// The socket drops mid-intro; the new one is told again, as an event: the phone that already left /turn stays.
	client.reconnectNow();
	last().open();
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 2, room: S });
	last().frame({ t: 'event', e: { kind: 'turn.you-up', turnId: 't-9' } });
	expect(youUp).toEqual(['t-9']);
	// A phone that first hears of its turn on the redial goes.
	last().frame({ t: 'event', e: { kind: 'turn.you-up', turnId: 't-10' } });
	expect(youUp).toEqual(['t-9', 't-10']);
});

test('D-38: a notice reaches onNotice with your turns, still naming one a delta already took out', () => {
	const heard: { key: string; mine: [string, string][] }[] = [];
	const { client, last } = setup({ onNotice: (n, mine) => heard.push({ key: n.key, mine: [...mine] }) });
	client.open();
	last().open();
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 1, room: snap('theo') });
	// Sam's turn goes first, then the notice that names it: the phone must still know it was Sam's.
	last().frame(delta(2, 2, [{ type: 'turn.remove', id: 'turn-sam-valerie' }]));
	const notice = {
		key: 'notice.line',
		by: { singerId: 'alex' },
		what: 'remove',
		turnId: 'turn-sam-valerie',
		at: '2026-12-03T20:00:00Z'
	} as const;
	last().frame({ t: 'event', e: { kind: 'notice', notice } });
	expect(heard).toEqual([{ key: 'notice.line', mine: [['turn-sam-valerie', 'valerie']] }]);
});

test("#3901: after a close or a session change, hello names whose room it holds, and another person's room drops the old turns", () => {
	const heard: [string, string][][] = [];
	const { client, last } = setup({ onNotice: (_n, mine) => heard.push([...mine]) });
	client.open();
	last().open();
	const theo = snap('theo');
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 1, room: theo });
	// The join page's close, then home's open: the held room is Sam's, and the hello says so.
	client.close();
	client.open();
	last().open();
	expect(last().sent[0]).toEqual({ t: 'hello', epoch: EPOCH, rev: 1, start: true, viewer: 'sam' });
	// Another tab's session made this phone Alex: the server sends Alex's room whole, and Sam's turns stop being "yours".
	client.reconnectNow();
	last().open();
	expect(last().sent[0]).toEqual({ t: 'hello', epoch: EPOCH, rev: 1, start: true, viewer: 'sam' });
	const alex = {
		...theo,
		me: { ...theo.me, singerId: 'alex', name: 'Alex' },
		turns: theo.turns.map((t) => ({ ...t, mine: false }))
	};
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 1, room: alex });
	const notice = {
		key: 'notice.line',
		by: { singerId: 'jo' },
		what: 'remove',
		turnId: 'turn-sam-valerie',
		at: '2026-12-03T20:00:00Z'
	} as const;
	last().frame({ t: 'event', e: { kind: 'notice', notice } });
	expect(heard).toEqual([[]]);
	client.close();
	client.open();
	last().open();
	expect(last().sent[0]).toEqual({ t: 'hello', epoch: EPOCH, rev: 1, start: true, viewer: 'alex' });
});

/** A coalescer with ST-003's shape that holds every delta until the test flushes it. */
function holdingCoalescer() {
	const queue: Delta[] = [];
	let apply: (b: Delta[]) => void = () => {};
	return {
		coalesce: (a: (b: Delta[]) => void) => {
			apply = a;
			return { push: (...ds: Delta[]) => void queue.push(...ds), clear: () => void queue.splice(0) };
		},
		flush: () => apply(queue.splice(0))
	};
}

test('01 §4.4: on a gap, deltas queued under the old rev are cleared and never land on the new snapshot', () => {
	const h = holdingCoalescer();
	const { client, last, store } = setup({ coalesce: h.coalesce });
	client.open();
	last().open();
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 1, room: S });
	last().frame(delta(2, 2, [{ type: 'tv.status', status: 'none' }]));
	last().frame(delta(4, 4, [{ type: 'tv.status', status: 'none' }]));
	expect(last().sent.at(-1)).toEqual({ t: 'resync' });
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 5, room: S });
	h.flush();
	expect(store.tv).toBe(S.tv.status);
	expect(store.rev).toBe(5);
});

for (const [why, ask] of [
	['a rev gap', (f: (d: ServerFrame) => void) => f(delta(4, 4, [{ type: 'tv.status', status: 'none' }]))],
	["TVS-34's resync()", (_f: unknown, c: InstanceType<typeof PartyClient>) => c.resync()]
] as const)
	test(`#3833: ${why} clears the waiting deltas; a drop before the snapshot says hello with the rev the store holds`, () => {
		const h = holdingCoalescer();
		const { client, last, store, c } = setup({ coalesce: h.coalesce });
		client.open();
		last().open();
		last().frame({ t: 'snapshot', epoch: EPOCH, rev: 1, room: S });
		// Rev 2 waits in the coalescer, then the resync drops it unapplied.
		last().frame(delta(2, 2, [{ type: 'tv.status', status: 'none' }]));
		ask((f) => last().frame(f), client);
		expect(last().sent.at(-1)).toEqual({ t: 'resync' });
		// The socket drops before the snapshot; the next one says hello.
		last().drop();
		c.advance(c.nextIn());
		last().open();
		h.flush();
		expect(store.tv).toBe(S.tv.status);
		// Rev 2 never reached the store, so the hello asks from rev 1, and the server sends rev 2 again.
		expect(last().sent[0]).toMatchObject({ t: 'hello', epoch: EPOCH, rev: 1 });
	});

test('#2980: the next turn going on stage keeps its song through the real coalescer, so the card can name it', async () => {
	const { createCoalescer } = await import('$lib/party/coalesce');
	const { client, last, store } = setup({ coalesce: (a) => createCoalescer(250, a) });
	client.open();
	last().open();
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 1, room: S });
	const uses = (id: string) => S.turns.filter((t) => t.songId === id).length + (S.now?.songId === id ? 1 : 0);
	const next = S.turns.find((t) => uses(t.songId) === 1 && !t.out)!;
	// The server's one frame: the turn leaves the line, and `playback` (applied at once) puts it on stage.
	last().frame(
		delta(2, 2, [
			{ type: 'turn.remove', id: next.id },
			playback({ ...S.now!, turnId: next.id, singer: next.singer, partner: null, songId: next.songId })
		])
	);
	expect(store.now?.songId).toBe(next.songId);
	expect(store.songView(next.songId)).not.toBeNull();
	client.close();
});

test("DL-BLD-27: a batch prunes once, so a song and the turn that names it again in one frame both stay (a swap's Undo)", () => {
	const h = holdingCoalescer();
	const { client, last, store } = setup({ coalesce: h.coalesce });
	client.open();
	last().open();
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 1, room: S });
	const uses = (id: string) => S.turns.filter((t) => t.songId === id).length;
	const turn = S.turns.find((t) => uses(t.songId) === 1 && !t.out)!;
	const old = S.songs.find((s) => s.id === turn.songId)!;
	const other = S.turns.find((t) => t.songId !== old.id)!.songId;
	// The swap: the turn takes another song, and the old one goes from the store.
	last().frame(delta(2, 2, [{ type: 'turn.upsert', turn: { ...turn, songId: other } }]));
	h.flush();
	expect(store.songs.has(old.id)).toBe(false);
	// The Undo: the old song, then the turn back on it, in one frame and one batch.
	last().frame(
		delta(3, 3, [
			{ type: 'song.upsert', song: old },
			{ type: 'turn.upsert', turn }
		])
	);
	h.flush();
	expect(store.songs.has(old.id)).toBe(true);
	expect(store.turnView(turn.id)?.song.id).toBe(old.id);
});

test('a delta queued when a snapshot lands is dropped, and the ones after it still apply', () => {
	const h = holdingCoalescer();
	const { client, last, store } = setup({ coalesce: h.coalesce });
	client.open();
	last().open();
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 1, room: S });
	last().frame(delta(2, 2, [{ type: 'tv.status', status: 'none' }]));
	last().frame({ t: 'snapshot', epoch: EPOCH, rev: 5, room: S });
	last().frame(delta(6, 6, [{ type: 'tv.status', status: 'reconnecting' }]));
	h.flush();
	expect(store.tv).toBe('reconnecting');
	expect(store.rev).toBe(6);
});

test('DL-BLD-34: the TV channel takes a fresh screen id on close 4004 and redials at once, never with the old id or an error', () => {
	const kept = new Map<string, string>();
	const storage = {
		getItem: (k: string) => kept.get(k) ?? null,
		setItem: (k: string, v: string) => void kept.set(k, v)
	} as unknown as Storage;
	const store = new PartyStore();
	const c = clock();
	const sockets: FakeSocket[] = [];
	const client = new PartyClient({
		role: 'tv',
		store,
		connect: (u) => (sockets.push(new FakeSocket(u)), sockets.at(-1)!),
		screenId: (fresh) => tvScreenId(storage, fresh),
		bindLifecycle: false,
		isVisible: () => true,
		setTimeoutFn: c.set,
		clearTimeoutFn: c.clear
	});
	client.open();
	const first = new URL(sockets[0]!.url, 'http://box').searchParams.get('screen');
	expect(first).toMatch(/^[A-Za-z0-9_-]{22}$/);
	sockets[0]!.open();
	sockets[0]!.drop(TV_RESCREEN_CLOSE_CODE);
	// Redialled at once, not after a backoff, and the page never left "online".
	expect(sockets).toHaveLength(2);
	const second = new URL(sockets[1]!.url, 'http://box').searchParams.get('screen');
	expect(second).toMatch(/^[A-Za-z0-9_-]{22}$/);
	expect(second).not.toBe(first);
	expect(store.connection).toBe('online');
	// Any other close is a normal drop, and keeps the new id.
	sockets[1]!.open();
	sockets[1]!.drop(1006);
	expect(store.connection).toBe('reconnecting');
	c.advance(c.nextIn());
	expect(new URL(sockets[2]!.url, 'http://box').searchParams.get('screen')).toBe(second);
	client.close();
});

test('AR-18: one PartyClient per page: a second openParty returns the first and opens no second socket', () => {
	const sockets: FakeSocket[] = [];
	const c = clock();
	const o = {
		role: 'phone' as const,
		store: new PartyStore(),
		connect: (u: string) => (sockets.push(new FakeSocket(u)), sockets.at(-1)!),
		bindLifecycle: false,
		setTimeoutFn: c.set,
		clearTimeoutFn: c.clear
	};
	// The singleton is module state, so a repeated run of this file may already hold one: count from here.
	const a = openParty(o);
	const opened = sockets.length;
	const b = openParty({ ...o, store: new PartyStore() });
	expect(b).toBe(a);
	expect(sockets.length).toBe(opened);
	a.close();
});

// #2265: the server ends these sockets on purpose; redialling would show "Reconnecting..." over the real state.
for (const [code, state, role] of [[LEFT_CLOSE_CODE, 'left', 'phone']] as const) {
	test(`close ${code} stops redialling and leaves connection "${state}"`, () => {
		const store = new PartyStore();
		const c = clock();
		const sockets: FakeSocket[] = [];
		const client = new PartyClient({
			role,
			store,
			connect: (u) => (sockets.push(new FakeSocket(u)), sockets.at(-1)!),
			bindLifecycle: false,
			isVisible: () => true,
			setTimeoutFn: c.set,
			clearTimeoutFn: c.clear
		});
		client.open();
		sockets[0]!.open();
		sockets[0]!.drop(code);
		expect(store.connection).toBe(state);
		// No retry, no heartbeat, nothing left armed: an hour later it is still the one socket.
		c.advance(60 * 60 * 1000);
		expect(sockets).toHaveLength(1);
		// S-01's Try again doesn't revive it either; only a fresh open() does.
		client.reconnectNow();
		expect(sockets).toHaveLength(1);
		expect(store.connection).toBe(state);
		client.open();
		expect(sockets).toHaveLength(2);
	});
}

// D-28: one screen too many is told by its snapshot, not a close (4003 is gone), and stops there as "full".
test('T-15: a TV one screen too many is "full", asks again every 8 s, and is in once a slot frees', () => {
	const store = new PartyStore();
	const c = clock();
	const sockets: FakeSocket[] = [];
	const seen: string[] = [];
	const client = new PartyClient({
		role: 'tv',
		store,
		tv: { snapshot: (room: { screen: { status: string } }) => void seen.push(room.screen.status) } as never,
		connect: (u) => (sockets.push(new FakeSocket(u)), sockets.at(-1)!),
		bindLifecycle: false,
		isVisible: () => true,
		setTimeoutFn: c.set,
		clearTimeoutFn: c.clear
	});
	const room = (status: string) => ({ screen: { id: '', role: 'main', status, limit: 4 } }) as never;
	client.open();
	sockets[0]!.open();
	sockets[0]!.frame({ t: 'snapshot', epoch: 'e1', rev: 1, room: room('too-many') });
	expect(store.connection).toBe('full');
	// The refused socket is let go at once, and nothing is asked before the 8 s are up.
	expect(sockets[0]!.closed).toBe(true);
	c.advance(FULL_RETRY_MS - 1);
	expect(sockets).toHaveLength(1);
	c.advance(1);
	expect(sockets).toHaveLength(2);
	// Still full: the new socket's open keeps "full" (no flicker to online), and the next ask is 8 s on.
	sockets[1]!.open();
	expect(store.connection).toBe('full');
	// #2778: a plain hello, not the refusal's epoch and rev, so being let in always brings the room whole.
	// The new TV says it shows the intro (T-03, D-37).
	expect(sockets[1]!.sent[0]).toEqual({ t: 'hello', start: true });
	sockets[1]!.frame({ t: 'snapshot', epoch: 'e1', rev: 1, room: room('too-many') });
	c.advance(FULL_RETRY_MS);
	expect(sockets).toHaveLength(3);
	// A slot freed: the server lets it in, and the TV is online with the room's own snapshot.
	sockets[2]!.open();
	sockets[2]!.frame({ t: 'snapshot', epoch: 'e1', rev: 2, room: room('ok') });
	expect(store.connection).toBe('online');
	expect(seen).toEqual(['too-many', 'too-many', 'ok']);
	// In, it asks no more (inside a heartbeat, which this fake never answers).
	c.advance(FULL_RETRY_MS * 1.5);
	expect(sockets).toHaveLength(3);
	// In: the next redial (a drop) says hello with the room's epoch and rev again, as any TV does.
	sockets[2]!.drop();
	c.advance(c.nextIn());
	sockets[3]!.open();
	expect(sockets[3]!.sent[0]).toEqual({ t: 'hello', epoch: 'e1', rev: 2, start: true });
	client.close();
});

// Each channel's terminal codes are its own: a code meant for the other channel is an ordinary drop.
for (const [code, role] of [
	[ADMIN_REFUSED_CLOSE_CODE, 'phone'],
	[LEFT_CLOSE_CODE, 'tv']
] as const) {
	test(`a ${role} that receives close ${code} reconnects`, () => {
		const store = new PartyStore();
		const c = clock();
		const sockets: FakeSocket[] = [];
		const client = new PartyClient(
			onParty(role, store, {
				connect: (u) => (sockets.push(new FakeSocket(u)), sockets.at(-1)!),
				bindLifecycle: false,
				isVisible: () => true,
				random: () => 0.5,
				setTimeoutFn: c.set,
				clearTimeoutFn: c.clear
			})
		);
		client.open();
		sockets[0]!.open();
		sockets[0]!.drop(code);
		expect(store.connection).toBe('reconnecting');
		c.advance(BACKOFF_MS[0]!);
		expect(sockets).toHaveLength(2);
		client.close();
	});
}
