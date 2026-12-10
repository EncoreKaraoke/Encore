// The redesign's one socket per page (01 §5.1-§5.4, AR-18, AR-20, AR-25, AR-26): hello with epoch and rev, a
// resync on a rev gap or a new epoch, backoff 0.5/1/2/4 s then 8 s ±20 % forever, and `hb` every 15 s while
// visible. It is the only writer of the store's connection and rev; a notice goes to `onNotice`.
// The contract's own files, not its barrel: the TV loads this client, and the barrel brings every schema (tv-bundle).
import { LEFT_CLOSE_CODE, TV_RESCREEN_CLOSE_CODE } from '$lib/contract/core/events';
import { ADMIN_REFUSED_CLOSE_CODE } from '$lib/contract/socket';
import type { AdminDelta, AdminSnapshot, PhoneRoom, TvSnapshot } from '$lib/contract/state';
import type { Connection, PartyStore } from './store.svelte';
import type { Delta, PersonRef, RoomNotice, ServerFrame } from './types';
import { phoneZone } from '../phone-zone';
import { ClockOffset } from './clock-offset';

/** The admin channel's store (D-45, ENC-ADMA-002's AdminStore): what this client writes on `role: 'admin'`. */
export interface AdminChannelStore {
	connection: Connection;
	rev: number;
	applySnapshot(s: AdminSnapshot): void;
	applyDeltas(batch: readonly AdminDelta[]): void;
}

/** The TV's (`$lib/tv/link.svelte`): its room goes to `tv`, so this store keeps only what the socket writes. */
export interface TvChannelStore {
	connection: Connection;
	rev: number;
	retryAt: number | null;
	clockOffsetMs: number;
}

type AnyDelta = Delta | AdminDelta;

export interface PartySocket {
	send(data: string): void;
	close(): void;
	onopen: (() => void) | null;
	onclose: ((ev?: { code?: number }) => void) | null;
	onmessage: ((ev: { data: string }) => void) | null;
	readyState?: number;
}

/** ST-003's coalescer as this client uses it: `push` each delta, batches come back through `apply`;
 *  `clear` drops what is still queued, because a resync's snapshot replaces it (01 §4.4). */
export interface Coalescer {
	/** One server frame's deltas: a frame applies as one batch when it must apply at once (coalesce.ts). */
	push(...ds: AnyDelta[]): void;
	clear(): void;
}

export interface PartyClientOptions {
	/** `admin`: `/ws?role=admin` (D-45), feeding an AdminChannelStore; it has no events, notices or `hb` answers. */
	role: 'phone' | 'tv' | 'admin';
	store: PartyStore | AdminChannelStore | TvChannelStore;
	connect?: (url: string) => PartySocket;
	/** Builds the coalescer around `apply`: ST-003's `(apply) => createCoalescer(250, apply)`. */
	coalesce?: (apply: (batch: AnyDelta[]) => void) => Coalescer;
	onYouUp?: (turnId: string) => void;
	onRemovedYou?: (by: PersonRef) => void;
	/** Frames this client does not consume itself: ack, reject, error, and events other than notices. */
	onFrame?: (frame: ServerFrame) => void;
	/** Each room notice, with the turns that were yours as this client last saw them (turn id → song id): a notice can
	 *  outrun the delta that removed the turn it names (D-38's owner toast). */
	onNotice?: (notice: RoomNotice, mine: ReadonlyMap<string, string>) => void;
	/** After a snapshot is applied: the offline queue replays here (AR-23). */
	onSnapshot?: () => void;
	/** Phone and TV: the build core serves, from each snapshot that names one (#4133). A new core sends a snapshot, as
	 *  its epoch is new, so a page hears of a new build on its first frame after the restart. */
	onBuild?: (build: string) => void;
	/** The server ended this socket on purpose (`left`, `removed`, `expired`); the client has stopped. */
	onTerminal?: (why: Connection) => void;
	/** The socket is open and `hello` is sent. A short drop is answered with the missed deltas, not a snapshot, so the
	 *  offline queue replays here too (AR-23). */
	onOpen?: () => void;
	/** The socket dropped (closed, or silent past an hb): what was sent on it gets no answer. */
	onDrop?: () => void;
	/** Admin (#5049): asked when a dial closes before it opens. The server refuses an upgrade with no session as a
	 *  plain HTTP 401, which a browser reports only as a 1006 close, so this says whether that was the door: true
	 *  ends the channel `expired`, as a 4401 does. The backoff runs meanwhile. */
	doorRefused?: () => Promise<boolean>;
	/** TV channel: the page's screen id, sent as `screen=`; `fresh` mints a new one. The TV page passes
	 *  `(fresh) => tvScreenId(undefined, fresh)` ($lib/party may not import $lib/tv). */
	screenId?: (fresh: boolean) => string;
	/** TV channel: the screen's own store (ENC-TVF-001, `$lib/tv/tv-store`). Its snapshot and every delta go there
	 *  rather than to `store`, which keeps the connection, rev and extras. */
	tv?: { snapshot(s: TvSnapshot, epoch: string, rev: number): void; delta(d: Delta): void };
	/** Dev fixtures' `?offline=1` (01 §7.1): the socket still runs, so the fixture's snapshot lands, but the page
	 *  reads `offline` throughout. Terminal closes still win. */
	holdOffline?: boolean;
	/** Dev fixtures' `?clock=`: the door built the room at the page's own pinned clock, so core's `hb` answers set no
	 *  offset (#3586's sync would move the page onto core's real time, past the moment). */
	keepClock?: boolean;
	/** Bind visibility/online/offline listeners. No-op outside a browser. */
	bindLifecycle?: boolean;
	isVisible?: () => boolean;
	isOnline?: () => boolean;
	random?: () => number;
	/** The wall clock `store.retryAt` is on. */
	now?: () => number;
	setTimeoutFn?: (fn: () => void, ms: number) => unknown;
	clearTimeoutFn?: (id: unknown) => void;
}

/** AR-25: the delays between tries; the last repeats forever. Each is jittered by ±20 %. */
export const BACKOFF_MS = [500, 1000, 2000, 4000, 8000];
/** T-15: a screen one too many asks again this often, the backoff's slowest step. */
export const FULL_RETRY_MS = 8000;
/** #5049: past a run's first failed dial, the admin asks the door every this many (about 32 s at the slowest step). */
const DOOR_EVERY = 4;
export const HEARTBEAT_MS = 15_000;
/** The server answers every `hb`; silence this long after one means the socket is gone without a close. */
export const LIVENESS_MS = 10_000;
/** #3970: a dial not open this long is dropped, so a socket stuck connecting backs off and tries again. */
export const DIAL_TIMEOUT_MS = 10_000;
/** Each stuck dial in a row waits one step longer, up to this, so a slow link can still finish its handshake. */
export const DIAL_TIMEOUT_MAX_MS = 30_000;

type TimerSlot = 'retry' | 'hb' | 'live' | 'dial';

// shortcut: until ST-003 (#2247) is wired in, batches apply as they arrive; pass `coalesce` to batch them.
const passThrough = (apply: (batch: AnyDelta[]) => void): Coalescer => ({
	push: (...ds) => ds.length > 0 && apply(ds),
	clear() {}
});

const hasDocument = () => typeof document !== 'undefined';

declare const __ENCORE_FIXTURES__: boolean | undefined;
/** Fixture builds only: a hook a test sets to see each batch the client applies (TV-60's `ws-burst.perf.ts`). */
const onApplied = () =>
	typeof __ENCORE_FIXTURES__ !== 'undefined' &&
	__ENCORE_FIXTURES__ &&
	(globalThis as { encOnApply?: () => void }).encOnApply?.();

/** Close codes that end the socket for good on each channel, and the state each leaves (#2265). Any other code
 *  reconnects. */
const TERMINAL: Record<PartyClientOptions['role'], Partial<Record<number, Connection>>> = {
	phone: { [LEFT_CLOSE_CODE]: 'left' },
	// A removed screen is told by its snapshot (T-15) and kept open (D-47), so no close code ends a TV.
	tv: {},
	admin: { [ADMIN_REFUSED_CLOSE_CODE]: 'expired' }
};

type OptionalHook =
	| 'doorRefused'
	| 'onYouUp'
	| 'onRemovedYou'
	| 'onFrame'
	| 'onNotice'
	| 'onSnapshot'
	| 'onBuild'
	| 'onTerminal'
	| 'onOpen'
	| 'onDrop'
	| 'screenId'
	| 'tv';

export class PartyClient {
	#o: Required<Omit<PartyClientOptions, OptionalHook>> & Pick<PartyClientOptions, OptionalHook>;
	#sock: PartySocket | null = null;
	#epoch: string | null = null;
	#rev = 0;
	#resyncing = false;
	#coalescer: Coalescer;
	#attempt = 0;
	#closed = true;
	#awaitingHb = false;
	/** This TV was told it is one screen too many, and is asking again (T-15). */
	#full = false;
	#timers: Record<TimerSlot, unknown> = { retry: null, hb: null, live: null, dial: null };
	#bound = false;
	/** Core's clock against this page's (#3586), from the `hb` answers. */
	#offset = new ClockOffset();
	/** Every turn that has been yours this session, turn id → song id. Ids are never reused, so it only grows. */
	#mine = new Map<string, string>();

	constructor(o: PartyClientOptions) {
		this.#o = {
			connect: (url) => new WebSocket(url) as unknown as PartySocket,
			bindLifecycle: true,
			holdOffline: false,
			keepClock: false,
			isVisible: () => !hasDocument() || document.visibilityState === 'visible',
			isOnline: () => typeof navigator === 'undefined' || navigator.onLine !== false,
			random: Math.random,
			now: Date.now,
			// Wrapped: a bare `setTimeout` called as a method throws "Illegal invocation" in browsers.
			setTimeoutFn: (fn, ms) => setTimeout(fn, ms),
			clearTimeoutFn: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
			...o,
			// After the spread: an explicit `coalesce: undefined` must not undo the default.
			coalesce: o.coalesce ?? passThrough
		};
		this.#coalescer = this.#o.coalesce((batch) => {
			if (this.#o.role === 'admin') (this.#o.store as AdminChannelStore).applyDeltas(batch as AdminDelta[]);
			else {
				this.#rememberMine();
				this.#applyBatch(batch as Delta[]);
			}
			this.#o.store.rev = this.#rev;
			this.#caughtUp();
			onApplied();
		});
	}

	#caughtUp(): void {
		if (this.#o.role === 'phone' && this.#party.catchingUp) this.#party.catchingUp = false;
	}

	/** Phone and TV write the party store; only `role: 'admin'` has the other one. */
	get #party(): PartyStore {
		return this.#o.store as PartyStore;
	}

	/** Until this page's first socket opens: a TV says `fresh=1` once, so the server treats it as a reload (D-48). */
	#fresh = true;

	get url(): string {
		const screen = this.#o.role === 'tv' ? this.#o.screenId?.(false) : '';
		// A phone says its zone, so night phases follow the room's clock when the box has no TZ (#2346).
		const tz = this.#o.role === 'phone' ? `&tz=${encodeURIComponent(phoneZone())}` : '';
		const fresh = this.#o.role === 'tv' && this.#fresh ? '&fresh=1' : '';
		return `/ws?role=${this.#o.role}${screen ? `&screen=${encodeURIComponent(screen)}` : ''}${tz}${fresh}`;
	}

	open(): void {
		if (!this.#closed) return;
		this.#closed = false;
		this.#bind();
		this.#dial();
	}

	close(): void {
		this.#closed = true;
		this.#unbind();
		this.#clearTimers();
		this.#discard();
	}

	/** AR-25a: drop any pending socket, reset the backoff and connect at once. S-01's Try again calls this. */
	reconnectNow(): void {
		if (this.#closed) return;
		this.#attempt = 0;
		this.#clearTimers();
		this.#discard();
		// Only a page's first dial is "connecting"; a redial reads as a reconnect.
		if (this.#o.store.connection === 'online') this.#setConnection('reconnecting');
		// The socket it dropped may have been dead without a close: what was sent on it gets no answer.
		this.#o.onDrop?.();
		this.#dial();
	}

	/** TVS-34: ask for the room whole again, as a skipped rev does; its snapshot replaces what is held. A socket still
	 *  connecting is kept, and says a plain `hello` once open (#4813); with none, the redial brings one. */
	resync(): void {
		if (this.#closed) return;
		if (this.send({ t: 'resync' })) {
			this.#resyncing = true;
			return this.#clearQueued();
		}
		if (this.#sock?.readyState !== 0) return this.reconnectNow();
		this.#askWhole = true;
		this.#clearQueued();
	}

	/** A resync was asked while the socket was connecting: its `hello` asks for the room whole (#4813). */
	#askWhole = false;

	/** Drops the deltas still in the coalescer, and the revs they counted (#3833): a redial before the resync's snapshot
	 *  lands says hello with the rev the store holds, so the server sends them again. */
	#clearQueued(): void {
		this.#coalescer.clear();
		this.#rev = this.#o.store.rev;
	}

	send(frame: object): boolean {
		const s = this.#sock;
		if (!s || (s.readyState !== undefined && s.readyState !== 1)) return false;
		try {
			s.send(JSON.stringify(frame));
			return true;
		} catch {
			return false;
		}
	}

	#applyBatch(batch: Delta[]): void {
		const moments = () => {
			for (const d of batch) {
				if (d.type === 'turn.you-up') this.#youUp(d.turnId);
				else if (d.type === 'room.removed-you') this.#o.onRemovedYou?.(d.by);
			}
		};
		if (this.#o.role === 'tv' && this.#o.tv) {
			moments();
			for (const d of batch) this.#o.tv.delta(d);
			return;
		}
		// One batch, one prune: a delta at a time would drop a song the batch's next turn.upsert names (a swap's Undo
		// sends the old song, then its turn back on it).
		this.#party.applyDeltas(batch);
		// A moment reads the state its batch brought, as when it was a batch of its own after the rest.
		moments();
	}

	/** The page's store says when the next attempt is (T-16); the admin channel's store has no such line. */
	#retryAt(at: number | null): void {
		const s = this.#o.store;
		if ('retryAt' in s && s.retryAt !== at) s.retryAt = at;
	}

	#dial(): void {
		this.#retryAt(null);
		const sock = this.#o.connect(this.url);
		this.#sock = sock;
		const deadline = Math.min(DIAL_TIMEOUT_MS * (this.#attempt + 1), DIAL_TIMEOUT_MAX_MS);
		this.#arm('dial', deadline, () => this.#dropped());
		let opened = false;
		sock.onopen = () => {
			opened = true;
			this.#disarm('dial');
			this.#fresh = false;
			// The backoff is not reset here: a socket that opens and is dropped before it says anything (a box still
			// `starting`) would be asked every 0.5 s forever (#4840). Its first frame resets it (#onMessage).
			this.#resyncing = false;
			// A refused screen asks plainly, so once let in it is always sent the room whole, never "nothing new" against
			// the refusal's rev (#2778).
			// D-37: this phone shows /turn's Start and this TV shows the intro (T-03), so a song waits in its intro for Start.
			const start = this.#o.role === 'admin' ? {} : { start: true };
			// #3901: whose room this phone holds, so a join or another tab's session gets the room whole, not its deltas.
			const viewer = this.#o.role === 'phone' ? { viewer: this.#party.me?.singerId ?? '' } : {};
			const whole = this.#askWhole;
			this.#askWhole = false;
			const catchUp = !!this.#epoch && !this.#full && !whole;
			this.send(
				catchUp ? { t: 'hello', epoch: this.#epoch, rev: this.#rev, ...start, ...viewer } : { t: 'hello', ...start }
			);
			// #5205: a phone back from a drop is caught up by the hello's answer, not by the socket opening.
			if (this.#o.role === 'phone' && catchUp) this.#party.catchingUp = true;
			// A refused screen asking again stays `full` until its snapshot says it is in.
			this.#setConnection(this.#full ? 'full' : 'online');
			this.#beat();
			this.#o.onOpen?.();
		};
		sock.onmessage = (ev) => this.#onMessage(ev.data);
		sock.onclose = (ev) => {
			// DL-BLD-34: another device sent this screen id. Take a new one and redial at once, with no error shown.
			if (this.#o.role === 'tv' && ev?.code === TV_RESCREEN_CLOSE_CODE && this.#o.screenId) {
				this.#o.screenId(true);
				this.#clearTimers();
				this.#discard();
				return this.#dial();
			}
			const terminal = ev?.code === undefined ? undefined : TERMINAL[this.#o.role][ev.code];
			if (terminal) {
				// The server ended this socket on purpose: stop, and let the screen say why.
				this.close();
				this.#setConnection(terminal);
				return this.#o.onTerminal?.(terminal);
			}
			this.#dropped();
			// The first failed dial of a run, then every 4th: with core down each ask is a failed fetch in the console.
			const ask = this.#attempt === 1 || this.#attempt % DOOR_EVERY === 0;
			if (!opened && ask && this.#o.doorRefused) void this.#askDoor(this.#o.doorRefused);
		};
	}

	#onMessage(data: string): void {
		this.#awaitingHb = false;
		let f: ServerFrame;
		try {
			f = JSON.parse(data) as ServerFrame;
		} catch {
			return;
		}
		// The server answered on this socket, so the next drop starts AR-25's backoff over; a `starting` answer doesn't.
		if (!(f.t === 'error' && f.code === 'starting')) this.#attempt = 0;
		switch (f.t) {
			case 'snapshot':
				return this.#snapshot(f);
			case 'delta':
				return this.#delta(f);
			case 'event':
				if (f.e.kind === 'notice') return this.#notice(f.e.notice);
				if (f.e.kind === 'turn.you-up') return this.#youUp(f.e.turnId);
				return this.#o.onFrame?.(f);
			case 'hb':
				// #3586: each answer is one sample of core's clock; the playhead is read on it.
				if (f.t0 !== undefined && f.at !== undefined && this.#o.role !== 'admin' && !this.#o.keepClock) {
					this.#offset.add(f.t0, f.at, this.#o.now());
					this.#party.clockOffsetMs = this.#offset.offsetMs ?? 0;
				}
				return;
			case 'error':
				// S-09-AT-11: the box is still starting. Not a drop: S-09 shows and the socket asks again on the backoff.
				if (f.code === 'starting' && this.#o.role === 'phone') {
					this.#party.starting = true;
					return this.#dropped();
				}
				return this.#o.onFrame?.(f);
			default:
				return this.#o.onFrame?.(f);
		}
	}

	#snapshot(f: Extract<ServerFrame, { t: 'snapshot' }>): void {
		this.#epoch = f.epoch;
		this.#rev = f.rev;
		this.#resyncing = false;
		// Deltas still queued were sent before this snapshot, which already holds them.
		this.#coalescer.clear();
		// One screen too many is told so in its snapshot (D-28, T-15), not by a close: let the screen say why, drop this
		// socket and ask again every FULL_RETRY_MS, so the screen opens by itself once a slot frees (its copy says so).
		if (this.#o.role === 'tv' && (f.room as TvSnapshot).screen?.status === 'too-many') {
			// The screen's store still takes it, so T-15 reads the limit that refused it.
			this.#o.tv?.snapshot(f.room as TvSnapshot, f.epoch, f.rev);
			this.#full = true;
			this.#clearTimers();
			this.#discard();
			this.#setConnection('full');
			return this.#arm('retry', FULL_RETRY_MS, () => this.#dial());
		}
		// Let in at last: the room's snapshot below replaces the refusal.
		if (this.#full) {
			this.#full = false;
			this.#setConnection('online');
		}
		if (this.#o.role === 'admin') (this.#o.store as AdminChannelStore).applySnapshot(f.room as AdminSnapshot);
		else if (this.#o.role === 'phone') {
			this.#party.starting = false;
			const room = f.room as PhoneRoom;
			// Another person's room (a join, another tab's session): the turns that were yours are not any more.
			if (room.me?.singerId !== this.#party.me?.singerId) this.#mine.clear();
			else this.#rememberMine();
			this.#party.applySnapshot(room);
			this.#rememberMine();
		}
		// A TvSnapshot is the TV screen's own store's, extras included (tv-apply.ts).
		else this.#o.tv?.snapshot(f.room as TvSnapshot, f.epoch, f.rev);
		this.#o.store.rev = f.rev;
		this.#caughtUp();
		if (f.build && this.#o.role !== 'admin') this.#o.onBuild?.(f.build);
		this.#o.onSnapshot?.();
	}

	#delta(f: Extract<ServerFrame, { t: 'delta' }>): void {
		// The hello's "nothing missed" (#5205): an empty delta at the rev this phone holds.
		if (!this.#resyncing && f.epoch === this.#epoch && f.d.length === 0 && f.rev === this.#rev) return this.#caughtUp();
		if (this.#resyncing || f.rev <= this.#rev) return;
		// AR-20: a new epoch or a skipped rev means this state can't be patched forward.
		if (f.epoch !== this.#epoch || f.from > this.#rev + 1) {
			this.#resyncing = true;
			this.#clearQueued();
			this.send({ t: 'resync' });
			return;
		}
		this.#rev = f.rev;
		this.#coalescer.push(...f.d);
	}

	/** The turn this page was last told it is up for: a redial in the same intro is told again (#4628), and must not
	 *  move a singer who already left /turn. */
	#youUpTold: string | null = null;
	#youUp(turnId: string): void {
		if (this.#youUpTold === turnId) return;
		this.#youUpTold = turnId;
		this.#o.onYouUp?.(turnId);
	}

	/** Adds the turns that are yours right now, the one on stage included, to `#mine`. */
	#rememberMine(): void {
		if (this.#o.role !== 'phone') return;
		const { me, turns, now } = this.#party;
		if (!me) return;
		for (const t of turns.values()) if (t.mine) this.#mine.set(t.id, t.songId);
		if (now && (now.singer.singerId === me.singerId || now.partner?.singerId === me.singerId))
			this.#mine.set(now.turnId, now.songId);
	}

	#notice(n: RoomNotice): void {
		this.#rememberMine();
		this.#o.onNotice?.(n, this.#mine);
	}

	/** One heartbeat while the page is visible; the next is always scheduled. */
	#beat(): void {
		// The admin channel answers no `hb` (API-092: a window with nothing new stays silent), so there its liveness
		// rests on the socket's close and the browser's offline event, not on this watchdog.
		if (this.#o.isVisible() && this.send({ t: 'hb', t0: this.#o.now() }) && this.#o.role !== 'admin') {
			this.#awaitingHb = true;
			this.#arm('live', LIVENESS_MS, () => {
				if (this.#awaitingHb) this.#dropped();
			});
		}
		this.#arm('hb', HEARTBEAT_MS, () => this.#beat());
	}

	/** #5049: a dial refused before it opened. A yes while still closed ends the channel `expired`. */
	async #askDoor(ask: () => Promise<boolean>): Promise<void> {
		const refused = await ask().catch(() => false);
		if (!refused || this.#closed || this.#sock?.readyState === 1) return;
		this.close();
		this.#setConnection('expired');
		this.#o.onTerminal?.('expired');
	}

	#dropped(): void {
		this.#clearTimers();
		this.#discard();
		if (this.#closed) return;
		this.#setConnection(this.#o.isOnline() ? 'reconnecting' : 'offline');
		this.#o.onDrop?.();
		const base = BACKOFF_MS[Math.min(this.#attempt, BACKOFF_MS.length - 1)]!;
		this.#attempt++;
		const wait = base * (0.8 + 0.4 * this.#o.random());
		this.#retryAt(this.#o.now() + wait);
		this.#arm('retry', wait, () => this.#dial());
	}

	#setConnection(next: Connection): void {
		if (this.#o.holdOffline && (next === 'online' || next === 'reconnecting')) next = 'offline';
		if (this.#o.store.connection !== next) this.#o.store.connection = next;
	}

	/** Handlers off first, so the old socket's own close can't run this client's drop logic. */
	#discard(): void {
		const s = this.#sock;
		this.#sock = null;
		if (!s) return;
		s.onopen = s.onclose = s.onmessage = null;
		try {
			s.close();
		} catch {
			// already gone
		}
	}

	#arm(which: TimerSlot, ms: number, fn: () => void): void {
		this.#disarm(which);
		this.#timers[which] = this.#o.setTimeoutFn(fn, ms);
	}

	#disarm(which: TimerSlot): void {
		if (this.#timers[which] !== null) this.#o.clearTimeoutFn(this.#timers[which]);
		this.#timers[which] = null;
	}

	#clearTimers(): void {
		for (const k of ['retry', 'hb', 'live', 'dial'] as const) this.#disarm(k);
		this.#awaitingHb = false;
	}

	// A socket still online rides out a network change: a heartbeat tests it (a dead one drops within LIVENESS_MS), as a
	// redial would cost a snapshot and a stage reload. The admin channel has no liveness, so it redials.
	#onOnline = () => {
		if (this.#o.store.connection === 'online' && this.#o.isVisible() && this.#o.role !== 'admin') this.#beat();
		else this.reconnectNow();
	};
	#onOffline = () => {
		if (this.#closed) return;
		this.#dropped();
		this.#setConnection('offline');
	};
	#onVisible = () => {
		// #3809: the phone page's own listener (shell/session.ts) redials first; one dial per trip to the front.
		if (!this.#o.isVisible() || this.#sock?.readyState === 0) return;
		if (this.#o.store.connection === 'online') this.#beat();
		else this.reconnectNow();
	};

	#bind(): void {
		if (!this.#o.bindLifecycle || this.#bound || !hasDocument() || typeof window === 'undefined') return;
		document.addEventListener('visibilitychange', this.#onVisible);
		window.addEventListener('online', this.#onOnline);
		window.addEventListener('offline', this.#onOffline);
		this.#bound = true;
	}

	#unbind(): void {
		if (!this.#bound) return;
		document.removeEventListener('visibilitychange', this.#onVisible);
		window.removeEventListener('online', this.#onOnline);
		window.removeEventListener('offline', this.#onOffline);
		this.#bound = false;
	}
}

let current: PartyClient | null = null;

/** AR-18: one PartyClient per page. A second call returns the first, already open. */
export function openParty(o: PartyClientOptions): PartyClient {
	current ??= new PartyClient(o);
	current.open();
	return current;
}
