// PartyClient's options, the stores and sockets it writes to, and the frames one channel reads (client.ts re-exports
// the public ones). The contract's own files, not its barrel: the TV loads the client (tv-bundle).
import type { AdminDelta, AdminSnapshot, TvSnapshot } from '$lib/contract/state';
import type { Connection, PartyStore } from './store.svelte';
import type { Delta, PersonRef, RoomNotice, ServerFrame } from './types';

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
	/** The socket is open and its hello not yet answered: the room shown may be stale (T-16 §5). */
	catchingUp: boolean;
}

/** The TV screen's own store (ENC-TVF-001, `$lib/tv/tv-store`): the TV channel's snapshot and every delta. */
export interface TvSink {
	snapshot(s: TvSnapshot, epoch: string, rev: number): void;
	delta(d: Delta): void;
}

/** A browser WebSocket is one as it is; a test's fake may take less in each handler. */
export interface PartySocket {
	send(data: string): void;
	close(): void;
	onopen: ((ev: Event) => void) | null;
	onclose: ((ev: CloseEvent) => void) | null;
	onmessage: ((ev: MessageEvent<string>) => void) | null;
	readyState?: number;
}

/** ST-003's coalescer as this client uses it: `push` each delta, batches come back through `apply`;
 *  `clear` drops what is still queued, because a resync's snapshot replaces it (01 §4.4). */
export interface Coalescer<D> {
	/** One server frame's deltas: a frame applies as one batch when it must apply at once (coalesce.ts). */
	push(...ds: D[]): void;
	clear(): void;
}

/** Builds the coalescer around `apply`: ST-003's `(apply) => createCoalescer(250, apply)`. */
export type Coalesce<D> = (apply: (batch: D[]) => void) => Coalescer<D>;

export type Snapshot<R> = { t: 'snapshot'; epoch: string; rev: number; room: R; build?: string };
export type Deltas<D> = { t: 'delta'; epoch: string; from: number; rev: number; d: D[] };
/** What one channel is sent: its own room's snapshot and deltas, and the frames every channel shares. */
export type Inbound<R, D> = Snapshot<R> | Deltas<D> | Exclude<ServerFrame, { t: 'snapshot' | 'delta' }>;

/** The options every channel takes; `role` and `store` (and the deltas they coalesce) are each channel's own. */
export interface ChannelOptions {
	connect?: (url: string) => PartySocket;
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
	/** Pass both, or neither for the page's own timers. */
	setTimeoutFn?: (fn: () => void, ms: number) => unknown;
	clearTimeoutFn?: (id: unknown) => void;
}

export interface PhoneOptions extends ChannelOptions {
	role: 'phone';
	store: PartyStore;
	coalesce?: Coalesce<Delta>;
}

/** The TV page's channel: its snapshot and every delta go to `tv`, the screen's own store, and `store` keeps the
 *  connection, rev and extras. */
export interface TvOptions extends ChannelOptions {
	role: 'tv';
	store: TvChannelStore;
	tv: TvSink;
	coalesce?: Coalesce<Delta>;
}

/** A TV channel with no screen store: its deltas go to a party store and its snapshots nowhere (the client's tests). */
export interface TvPartyOptions extends ChannelOptions {
	role: 'tv';
	store: PartyStore;
	tv?: undefined;
	coalesce?: Coalesce<Delta>;
}

/** `/ws?role=admin` (D-45), feeding an AdminChannelStore; it has no events, notices or `hb` answers. */
export interface AdminOptions extends ChannelOptions {
	role: 'admin';
	store: AdminChannelStore;
	coalesce?: Coalesce<AdminDelta>;
}

export type PartyClientOptions = PhoneOptions | TvOptions | TvPartyOptions | AdminOptions;

/** What a channel does with its own room: `refused` says a snapshot turns this screen away (T-15). */
export interface Sink<R, D> {
	refused?: (room: R) => boolean;
	write(f: Snapshot<R>): void;
	apply(batch: D[]): void;
}
