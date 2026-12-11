// The phone's optimistic ops and offline queue (01 §5.3; AR-21 to AR-24, AR-23c). An op applies at once, is sent, and is
// done on its `ack`; a `reject` rolls it back and says why in the code's own words. Offline, only your own ops queue
// (your Add, removing your pick, your playlist edits), in localStorage, and replay once after the next snapshot with
// their original opId, which the server dedupes (D-20). Undo is `line.undo` with the ack's token (AR-24). UI-free: the
// layout hands in the toasts. See docs/FRONTEND.md#the-ops-queue.
import { en } from '../copy/en';
import type { Component } from 'svelte';
import type { BanShame, ErrorCode, OpId, RoomOp, UndoToken } from '../contract';
import type { ServerFrame } from '../contract/socket';
import { request } from './api';
import type { PartyStore } from './store.svelte';
import { uuid } from '$lib/uuid';

/** Where a finished op tells the phone (the layout wires these to C9's toasts). */
export interface OpSink {
	/** It landed and can be undone: the toast with Undo. */
	undo(message: string, token: UndoToken, o?: ToastLine): void;
	/** It was refused, or could not be sent: the toast in the code's own words. */
	fail(message: string): void;
	/** It waits on this phone until the socket is back. */
	saved(message: string, o?: ToastLine): void;
	/** It landed and its Undo is an op of the phone's own (an Add's is removing that turn): the toast with Undo.
	 *  `queues`: offline, the queue holds that op (AR-23), so the Undo works with the socket down; else it waits
	 *  (S-05 §6, #5019). */
	inverse?(message: string, run: () => void, o?: ToastLine, queues?: boolean): void;
	/** C-24: a room control was locked under the op (a race). True when it opened the locked sheet instead of a toast. */
	locked?(op: RoomOp): boolean;
	/** D-49: the song is banned. The popup says so instead of any toast (G-06 §12); `songId` is the song it tried. */
	banned?(shame: BanShame, songId: string, title: string | undefined): void;
	/** S-01 §6: an op that can't wait on this phone was tapped before its control dimmed (S-01's 3 s, a first dial). */
	offline?(): void;
}

/** A landed op's second toast line: what the TV says about it (H-05 §6, `toast.onTv`), and the icon before its
 *  sentence (S-05 §3). */
export interface ToastLine {
	tv?: string;
	icon?: Component;
}

export interface Sender {
	/** False when there is no open socket. */
	send(frame: object): boolean;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** An own op kept on this phone while offline: a socket command, or a playlist write over HTTP. `nightId` is the night
 *  it was made in (`RoomView.nightId`, D-20): it replays only then, so an Add left from an earlier night never lands in
 *  the next one, though a box keeps one room for good. A command's `title` is its song's, so a replayed Add refused
 *  `song_banned` can still name it after a reload (D-49). `singerId` is who made it: it replays only for them, so the
 *  next singer on a handed-over phone never sends it (#4601). A playlist write is the person's own data, not the
 *  room's: it is bound to its `owner` (the person, else the singer) instead, so it outlives the night and is kept
 *  even before the first snapshot names one (#5315). */
export type QueuedOp = { opId: OpId; nightId: string; singerId: string } & (
	| { kind: 'cmd'; op: RoomOp; title?: string }
	| { kind: 'http'; method: 'PUT' | 'PATCH'; path: string; body: unknown; owner?: string }
);
type HttpOp = Extract<QueuedOp, { kind: 'http' }>;

export interface RunOptions {
	/** Apply at once; return how to take it back. */
	apply?: () => () => void;
	/** The toast's sentence once it lands: with Undo when the ack carries a token, else a plain one. A function is read
	 *  on the ack, so it can name what the server just said (G-05's "You're 3rd, about 10 min"). */
	message?: string | (() => string);
	/** The op that takes it back when the server signs no token for it (G-05: an Add's Undo removes its turn). */
	inverse?: RoomOp;
	/** The inverse runs only while this is still true when Undo is tapped (H-05: the song on stage is unchanged). */
	inverseWhile?: () => boolean;
	/** The TV's line under the toast's sentence. */
	tv?: string;
	/** The icon before the toast's sentence (a removal's minus). */
	icon?: Component;
	/** The song's title, for the banned-song popup when the server refuses it (D-49). */
	title?: string;
	/** Told once the op lands (true) or is refused (false), after which the usual toast still shows: for a screen
	 *  that waits on the answer before it moves (G-24's Start and Move us later). */
	onSettled?: (ok: boolean) => void;
	/** A refusal in this op's own words, read when it lands: null says nothing (IN-02, a skip landing on your own
	 *  turn: the tap got what it asked for), undefined keeps the code's usual words. */
	refusalCopy?: (code: ErrorCode) => string | null | undefined;
}

export const QUEUE_KEY = 'enc-ops';
/** The opIds last taken off the queue, so another tab doesn't put them back (#4188). */
export const DONE_KEY = 'enc-ops-done';
const DONE_KEPT = 100;
const RETRY_MS = 200;
const RETRY_MAX_MS = 3_200;
/** How long a replayed command's answer is waited on before it is sent again, then before the socket is redialed. */
const ANSWER_MS = 10_000;

/** This phone's person changed (Leave, a new join): the last one's waiting ops go with them (#4601). */
export function forgetQueue(storage: Pick<Storage, 'removeItem'> | undefined): void {
	try {
		storage?.removeItem(QUEUE_KEY);
		storage?.removeItem(DONE_KEY);
	} catch {
		// private mode: nothing was kept
	}
}

/** Removed from the room (S-08, DL-OWN-21): the room's waiting commands go (#4601), but your playlist edits are your
 *  own data and stay, bound to their owner (#5315), as your lists do. */
export function forgetRoomOps(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined): void {
	try {
		const list: unknown = JSON.parse(storage?.getItem(QUEUE_KEY) ?? '[]');
		const own = Array.isArray(list) ? list.filter((q: QueuedOp) => q?.kind === 'http' && !!q.owner) : [];
		forgetQueue(storage);
		if (own.length) storage?.setItem(QUEUE_KEY, JSON.stringify(own));
	} catch {
		forgetQueue(storage);
	}
}

interface Pending {
	rollback: () => void;
	message?: string | (() => string);
	inverse?: RoomOp;
	inverseWhile?: () => boolean;
	tv?: string;
	icon?: Component;
	/** A queued replay: a refusal of a turn that is already gone says nothing (AR-23). */
	replayed?: boolean;
	/** The op as sent, and its song's title: a `song_banned` reject names the song it tried (D-49). */
	op?: RoomOp;
	title?: string;
	/** Your own op (AR-23), read when it was sent: its tick may have taken the turn off this phone since. */
	own?: boolean;
	settle?: (r: { ok: true } | { ok: false; code: ErrorCode; detail?: Record<string, string> }) => void;
	onSettled?: (ok: boolean) => void;
	refusalCopy?: (code: ErrorCode) => string | null | undefined;
	/** #5204: the frame as sent. A drop before its answer holds it (`held`) for one resend on the next socket, same
	 *  opId: core answers an op it already applied with its first ack (D-20), so a lost ack is no false failure. */
	frame?: object;
	held?: boolean;
	resent?: boolean;
}

/** The server's reason for the singer's processing cap (`processRefusal`'s `over-limit`), on a refused add or Undo. */
const overLimit = (detail?: Record<string, string>) => detail?.reason === 'over-limit';

export class OpQueue {
	#client: Sender;
	#store: PartyStore;
	#sink: OpSink;
	#storage: Store | null;
	#newId: () => OpId;
	#pending = new Map<OpId, Pending>();
	/** The ops this tab queued that no tab has taken off yet: another tab writing from a stale view may drop them. */
	#mine = new Map<OpId, QueuedOp>();
	#replaying = false;
	/** A replay was asked for while a pass ran. */
	#again = false;
	#settleMs: number;
	#setTimeout: (fn: () => void, ms: number) => unknown;
	#onStuck: () => void;
	/** #4732: the wait before a pass resends what the flood guard turned away; doubles until that op is answered
	 *  otherwise. Another op's ack says nothing about the bucket's refill for this one. */
	#retryMs = 0;
	#retrying = false;
	#retryOpId: OpId | null = null;
	#owner: () => string | null;

	/** `owner`: whose playlist writes this phone sends, the person else the singer; on a cold load offline, the one
	 *  this phone last was (`phoneOwner`). Without it, the store's `me`.
	 *  `settleMs`: the store's coalescing window (01 §4.4); a deferred toast sentence is read that long after its ack.
	 *  `onStuck`: a replayed command went unanswered twice (#4827); drop the socket, as PartyClient's `reconnectNow`,
	 *  so the redial's open replays the queue from the top. Without it (a test, a tool) the command stays pending after
	 *  the second wait, and the queue waits until the socket drops on its own. */
	constructor(o: {
		client: Sender;
		store: PartyStore;
		sink: OpSink;
		onStuck?: () => void;
		storage?: Store | null;
		newId?: () => OpId;
		settleMs?: number;
		setTimeoutFn?: (fn: () => void, ms: number) => unknown;
		owner?: () => string | null;
	}) {
		this.#owner = o.owner ?? (() => this.#store.me?.personId ?? this.#store.me?.singerId ?? null);
		this.#onStuck = o.onStuck ?? (() => {});
		this.#client = o.client;
		this.#store = o.store;
		this.#sink = o.sink;
		this.#storage = o.storage ?? null;
		this.#newId = o.newId ?? uuid;
		this.#settleMs = o.settleMs ?? 0;
		this.#setTimeout = o.setTimeoutFn ?? ((fn, ms) => setTimeout(fn, ms));
	}

	get online(): boolean {
		return this.#store.connection === 'online';
	}

	/** An op is sent and not yet acked or rejected (#4133: a phone doesn't move to a new build then). */
	get sending(): boolean {
		return this.#pending.size > 0;
	}

	/** An Add of this song is on its way or waits on this phone, so it is not one of your turns yet (#4173). */
	adding(songId: string): boolean {
		const isAdd = (op?: RoomOp) => op?.op === 'line.add' && op.songId === songId;
		const nightId = this.#nightId();
		return (
			[...this.#pending.values()].some((p) => isAdd(p.op)) ||
			this.#queued().some(
				(q) => q.kind === 'cmd' && q.nightId === nightId && q.singerId === this.#singerId() && isAdd(q.op)
			)
		);
	}

	/** When this phone last moved the line itself (`line.*`), so a move it caused is not told back to it (deck-bump.ts). */
	lineOpAt = 0;

	/** A socket op. Online: applied, sent, settled by its ack or reject. Offline: queued if it is your own (AR-23),
	 *  else refused with null and the sink's `offline` (#5348: a tap before its control dimmed says why). */
	run(op: RoomOp, o: RunOptions = {}): OpId | null {
		const opId = this.#newId();
		if (op.op.startsWith('line.')) this.lineOpAt = Date.now();
		if (!this.online) {
			const nightId = this.#nightId();
			const singerId = this.#singerId();
			if (!nightId || !singerId || !this.#ownQueueable(op)) {
				this.#sink.offline?.();
				return null;
			}
			o.apply?.();
			this.#enqueue({ kind: 'cmd', opId, nightId, singerId, op, ...(o.title !== undefined && { title: o.title }) });
			this.#sink.saved(en.line.offlineMine);
			return opId;
		}
		const own = this.#ownQueueable(op);
		const rollback = o.apply?.() ?? (() => {});
		const p: Pending = {
			rollback,
			own,
			message: o.message,
			inverse: o.inverse,
			inverseWhile: o.inverseWhile,
			tv: o.tv,
			icon: o.icon,
			op,
			title: o.title,
			onSettled: o.onSettled,
			refusalCopy: o.refusalCopy,
			frame: { t: 'cmd', opId, op }
		};
		// Your own op while the queue still holds yours (a replay the flood guard is holding) goes behind them, so it
		// never lands first; its answer still toasts as a live tap's. A pass is started, as none may be under way (one
		// stopped on a network failure); one already waiting on an answer sends nothing new, and during the flood guard's
		// wait the wait's own pass sends it.
		if (own && this.#queued().some((q) => this.#ours(q))) {
			this.#live.set(opId, p);
			this.#keep(opId, p);
			if (!this.#retrying) void this.replay();
			return opId;
		}
		this.#pending.set(opId, p);
		if (this.#client.send(p.frame!)) return opId;
		// The store still reads online, but the socket is gone: your own op waits for it, as on a drop (AR-23).
		if (this.#keep(opId, p)) this.#sink.saved(en.line.offlineMine);
		else this.#settle(opId, 'network');
		return opId;
	}

	/** Own ops (`run`) waiting behind the queue's: what their answer says, read when the replayed command is answered. */
	#live = new Map<OpId, Pending>();

	/** The pending op, with its live tap's toast and rollback when it went behind the queue. */
	#get(opId: OpId): Pending | undefined {
		const p = this.#pending.get(opId);
		const live = p && this.#live.get(opId);
		return live ? { ...p, ...live, replayed: true } : p;
	}

	/** Your own op (AR-23) is kept on this phone, still applied, to go with its opId (D-20) on the next pass. */
	#keep(opId: OpId, p: Pending): boolean {
		const nightId = this.#nightId();
		const singerId = this.#singerId();
		if (!p.own || !p.op || !nightId || !singerId) return false;
		this.#pending.delete(opId);
		this.#enqueue({ kind: 'cmd', opId, nightId, singerId, op: p.op, ...(p.title !== undefined && { title: p.title }) });
		return true;
	}

	/** Ours to send now: a command of this night and singer; a playlist write of this owner, whatever the night. */
	#ours(q: QueuedOp): boolean {
		if (q.kind === 'http' && q.owner !== undefined) return q.owner === this.#owner();
		return q.nightId === this.#nightId() && q.singerId === this.#singerId();
	}

	/** A playlist write (AR-23c): sent with `Idempotency-Key: <opId>`, or queued offline for its owner. Resolves true
	 *  once it landed or was queued. */
	async write(method: 'PUT' | 'PATCH', path: string, body: unknown, o: RunOptions = {}): Promise<boolean> {
		const opId = this.#newId();
		const owner = this.#owner();
		// Offline with no owner known at all: nothing to keep it for (its control is disabled then).
		if (!this.online && !owner) return false;
		const rollback = o.apply?.() ?? (() => {});
		const q = { kind: 'http', opId, nightId: '', singerId: '', method, path, body, owner: owner ?? '' } as const;
		if (!this.online) {
			this.#enqueue(q);
			this.#sink.saved(en.line.offlineMine);
			return true;
		}
		const res = await this.#http(q);
		if (res.ok) return true;
		rollback();
		this.#sink.fail(this.#copy(res.code, 'http'));
		return false;
	}

	/** Playlist writes kept elsewhere before this queue held them (G-13's retired store, #5315), each with its own
	 *  `opId`, so a resend of one the server already took is answered from its replay. Added once: an `opId` already
	 *  queued is skipped. */
	adopt(writes: { opId: OpId; owner: string; method: 'PUT' | 'PATCH'; path: string; body: unknown }[]): void {
		const have = new Set(this.#queued().map((q) => q.opId));
		for (const w of writes) if (!have.has(w.opId)) this.#enqueue({ kind: 'http', nightId: '', singerId: '', ...w });
	}

	/** The bodies of your playlist writes to `path` still waiting on this phone, in order, so a page can show them
	 *  over the server's answer until the next pass sends them. */
	waiting(path: string): unknown[] {
		return this.#queued()
			.filter((q): q is HttpOp => q.kind === 'http' && q.path === path && this.#ours(q))
			.map((q) => q.body);
	}

	/** AR-24: Undo is an op against the current line, for C9's UndoSender. `undo_expired` resolves with the reason
	 *  alone (the toast says "Too late to undo: {why}."); any other failure rejects, so the toast shows its failed
	 *  state. `locked` resolves as such, for the sender to open C-24 (#4985). */
	undo(
		token: UndoToken
	): Promise<{ ok: true } | { ok: false; why: string } | { ok: false; line: string } | { ok: false; locked: true }> {
		// An Undo is this phone moving the line too (a skip's puts a turn back ahead of mine): no bump told back (#5150).
		this.lineOpAt = Date.now();
		return new Promise((resolve, reject) => {
			const opId = this.#newId();
			const frame = { t: 'cmd', opId, op: { op: 'line.undo', undo: token } };
			this.#pending.set(opId, {
				rollback: () => {},
				frame,
				settle: (r) =>
					r.ok
						? resolve(r)
						: r.code === 'undo_expired'
							? resolve({ ok: false, why: en.toast.why.songChanged })
							: r.code === 'locked'
								? resolve({ ok: false, locked: true })
								: overLimit(r.detail)
									? resolve({ ok: false, line: en.errors.overLimit })
									: reject(new Error(r.code))
			});
			if (!this.#client.send(frame)) this.#settle(opId, 'network');
		});
	}

	/** The frames PartyClient hands on (`onFrame`): true when this queue consumed it. */
	onFrame(f: ServerFrame): boolean {
		if (f.t === 'ack') {
			const p = this.#get(f.opId);
			if (!p) return false;
			this.#pending.delete(f.opId);
			this.#unqueue(f.opId);
			this.#answered(f.opId, p);
			p.settle?.({ ok: true });
			p.onSettled?.(true);
			const show = () => {
				const message = typeof p.message === 'function' ? p.message() : p.message;
				if (!message) return;
				const { inverse, inverseWhile } = p;
				const line = p.tv || p.icon ? { ...(p.tv && { tv: p.tv }), ...(p.icon && { icon: p.icon }) } : undefined;
				if (f.undo) this.#sink.undo(message, f.undo, line);
				else if (inverse && this.#sink.inverse)
					this.#sink.inverse(
						message,
						() => {
							// A late inverse would act on another song: it does nothing (H-05 §7).
							if (!inverseWhile || inverseWhile()) void this.run(inverse);
						},
						line,
						this.#ownQueueable(inverse)
					);
				else this.#sink.saved(message, line);
			};
			// A sentence read from the store waits one coalescing window, so the deltas that came with the ack are in.
			if (typeof p.message === 'function' && this.#settleMs > 0) this.#setTimeout(show, this.#settleMs);
			else show();
			return true;
		}
		if (f.t === 'reject') {
			const p = this.#get(f.opId);
			if (!p) return false;
			const songId = p.op && 'songId' in p.op ? p.op.songId : undefined;
			const shame = f.detail?.shame;
			if (f.code === 'song_banned' && songId && (shame === 'builtin' || shame === 'custom') && this.#sink.banned) {
				// The tick rolls back with no toast, a replayed Add included: the popup is the whole answer (G-06 §12).
				this.#pending.delete(f.opId);
				this.#unqueue(f.opId);
				this.#answered(f.opId, p);
				p.rollback();
				p.settle?.({ ok: false, code: f.code });
				p.onSettled?.(false); // a screen waiting on the answer moves on, as for any refusal
				this.#sink.banned(shame, songId, p.title);
				return true;
			}
			this.#settle(f.opId, f.code, f.detail);
			return true;
		}
		return false;
	}

	/** A socket opened (PartyClient `onOpen`). A short drop is answered with the missed deltas, not a snapshot, so the
	 *  queue replays now; replays sent on the dropped socket may never have landed, so they go again. An op held over
	 *  the drop goes again once, with its opId (#5204). */
	resume(): Promise<void> {
		for (const [opId, p] of this.#pending) {
			if (p.replayed) this.#pending.delete(opId);
			else if (p.held) this.#resend(opId, p);
		}
		return this.replay();
	}

	/** The socket dropped (PartyClient `onDrop`): an op sent on it gets no answer. Your own (AR-23) is kept on this
	 *  phone, still applied, and goes again on the next open with its opId (D-20). Any other is held, still applied and
	 *  with no toast, for one resend on the next open (#5204); one already resent, or with no open in ANSWER_MS, fails as
	 *  a network error, so its control can be tapped again. A queued replay stays queued. */
	dropped(): void {
		let kept = false;
		for (const [opId, p] of this.#pending) {
			if (p.replayed || p.held) continue;
			if (this.#keep(opId, p)) kept = true;
			else if (p.frame && !p.resent) this.#hold(opId, { ...p, held: true });
			else this.#settle(opId, 'network');
		}
		if (kept) this.#sink.saved(en.line.offlineMine);
	}

	#hold(opId: OpId, held: Pending): void {
		this.#pending.set(opId, held);
		this.#awaitAnswer(opId, held, () => this.#settle(opId, 'network'));
	}

	/** A new entry, so the held one's wait is a no-op; this send's own wait fails it if it goes unanswered too. */
	#resend(opId: OpId, p: Pending): void {
		const sent: Pending = { ...p, held: false, resent: true };
		this.#pending.set(opId, sent);
		if (!this.#client.send(p.frame!)) return this.#settle(opId, 'network');
		this.#awaitAnswer(opId, sent, () => this.#settle(opId, 'network'));
	}

	/** After the socket opens, after each snapshot, and on each replayed command's answer: the queue in order, one op at
	 *  a time, each with its own opId. A command is the last thing a pass sends: the next goes once it is answered, so a
	 *  refused one (the flood guard's, kept and resent) can never let a later Add land before it. One with no answer in
	 *  ANSWER_MS goes again, same opId; a second silence redials, and the new socket's open replays from the top, so a
	 *  lost frame can't hold the queue and nothing goes out of order. Ops made on another
	 *  night are dropped first. One pass at a time: one asked for during a pass (a socket that dropped and reopened under
	 *  it, #3834) runs when it ends. A network failure stops the pass and keeps that op and the rest for the next one. */
	async replay(): Promise<void> {
		if (this.#replaying) return void (this.#again = true);
		this.#replaying = true;
		try {
			do {
				this.#again = false;
				await this.#pass();
			} while (this.#again);
		} finally {
			this.#replaying = false;
		}
	}

	async #pass(): Promise<void> {
		const room = !!this.#nightId() && !!this.#singerId();
		const owner = this.#owner();
		const all = this.#queued();
		const owned = (q: QueuedOp) => q.kind === 'http' && q.owner !== undefined;
		// What can't be sent any more goes: a command of another night or singer, once both are known; a playlist write
		// of another owner, once this phone's is known (forgetPlaylists drops their lists the same way).
		this.#unqueue(...all.filter((q) => !this.#ours(q) && (owned(q) ? !!owner : room)).map((q) => q.opId));
		// Playlist writes go even with no night or singer yet; commands wait for both.
		const here = all.filter((q) => this.#ours(q) && (owned(q) || room));
		for (const q of here) {
			if (q.kind === 'cmd') {
				// Already sent on this socket (the open's pass, then its snapshot's): its answer goes on.
				if (this.#pending.has(q.opId)) return;
				// The ack or reject settles it, and runs the next pass (a resend reuses the opId).
				const sent: Pending = { rollback: () => {}, replayed: true, op: q.op, title: q.title };
				this.#pending.set(q.opId, sent);
				const frame = { t: 'cmd', opId: q.opId, op: q.op, nightId: q.nightId };
				if (!this.#client.send(frame)) return void this.#pending.delete(q.opId);
				// No answer (a frame lost on a live socket): once more, then a redial, so the queue never waits for good.
				this.#awaitAnswer(q.opId, sent, () => {
					if (!this.#client.send(frame)) return void this.#pending.delete(q.opId);
					this.#awaitAnswer(q.opId, sent, () => this.#onStuck());
				});
				return;
			}
			const res = await this.#http(q);
			if (res.ok) continue;
			if (res.code === 'network') return;
			// The flood guard's 429 isn't the edit's: it stays queued and goes again after the backoff (#4664's rule).
			if (res.code === 'rate_limited') return this.#retrySoon(q.opId);
			// AR-23c: a real refusal (a stale or gone list) is dropped with Couldn't save.
			this.#unqueue(q.opId);
			// An Add the list already has landed: its own first send after a restart, or another phone's, as the save
			// sheet reads it (§11). No word (#5277).
			if (res.code === 'duplicate' && (q.body as { op?: string } | null)?.op === 'add') continue;
			this.#sink.fail(en.state.couldntSaveShort);
		}
	}

	#settle(opId: OpId, code: ErrorCode | 'network', detail?: Record<string, string>): void {
		const p = this.#get(opId);
		if (!p) return;
		const live = this.#live.has(opId);
		this.#pending.delete(opId);
		// #4664: a flood guard's refusal isn't the op's: it stays queued and applied, unannounced, and a pass sends it
		// again once the bucket has refilled (#4732), not only on the next snapshot.
		if (p.replayed && code === 'rate_limited') return this.#retrySoon(opId);
		p.rollback();
		p.onSettled?.(false);
		if (p.settle)
			return p.settle({ ok: false, code: code === 'network' ? 'internal' : code, ...(detail && { detail }) });
		if (p.replayed) {
			this.#unqueue(opId);
			this.#answered(opId, p);
			// AR-23: a removal whose turn is already gone (removed from the room, the night over) is dropped quietly; a
			// live tap that waited behind the queue still hears why.
			if (!live && (code === 'not_found' || code === 'room_ended' || code === 'not_joined')) return;
			// The socket answers a removal of a turn it no longer has `stale` (`unknownEntry`), not `not_found`.
			if (!live && code === 'stale' && p.op?.op === 'line.remove') return;
		}
		// #4743: past the singer's cap, the cap's own line, whatever the op's own words would be.
		const own = overLimit(detail) ? en.errors.overLimit : code === 'network' ? undefined : p.refusalCopy?.(code);
		if (own === null) return;
		// C-24 §5 Refused: rolled back above, then the sheet for that control (D-02 "the client shows C-24").
		if (code === 'locked' && p.op && this.#sink.locked?.(p.op)) return;
		this.#sink.fail(own ?? this.#copy(code));
	}

	/** `silent` runs if this very send of `opId` is still unanswered after ANSWER_MS; an answer, or a resend on a new
	 *  socket (a new pending entry), makes it a no-op. */
	#awaitAnswer(opId: OpId, sent: Pending, silent: () => void): void {
		this.#setTimeout(() => {
			if (this.#pending.get(opId) === sent) silent();
		}, ANSWER_MS);
	}

	/** One pass after the wait, 200 ms then doubling to 3.2 s: core's bucket gives a token per 100 ms (SERVER.md). */
	#retrySoon(opId: OpId): void {
		this.#retryOpId = opId;
		if (this.#retrying) return;
		this.#retrying = true;
		this.#retryMs = Math.min(Math.max(RETRY_MS, this.#retryMs * 2), RETRY_MAX_MS);
		this.#setTimeout(() => {
			this.#retrying = false;
			if (this.online) void this.replay();
		}, this.#retryMs);
	}

	/** A replayed command is off the wire, landed or refused for good: the flood wait starts over if it was the op
	 *  turned away, and the queue goes on with the next one. */
	#answered(opId: OpId, p: Pending): void {
		this.#live.delete(opId);
		if (opId === this.#retryOpId) {
			this.#retryOpId = null;
			this.#retryMs = 0;
		}
		if (p.replayed) void this.replay();
	}

	/** A code in its own words (AR-27); `locked` is C-24's sentence, naming the host. */
	#copy(code: ErrorCode | 'network', via: 'socket' | 'http' = 'socket'): string {
		if (code === 'locked') return en.host.locked.body(this.#hostName());
		// #5332: the socket's per-singer bucket refills in about 100 ms, so "wait a minute" overstates it. An HTTP route's
		// window may be longer, so a playlist write keeps the code's own words.
		if (code === 'rate_limited' && via === 'socket') return en.errors.tooManyTaps;
		const words = (en.errors as Record<string, unknown>)[code];
		// The toast has no Try again button, so its words promise none (#5332).
		return typeof words === 'string' ? words : en.state.couldntSaveShort;
	}

	#hostName(): string {
		const host = this.#store.room?.host?.by.singerId;
		return (host && this.#store.people.get(host)?.firstName) || en.singer.host;
	}

	#ownQueueable(op: RoomOp): boolean {
		if (op.op === 'line.add') return true;
		if (op.op === 'line.remove') return this.#store.turns.get(op.turnId)?.mine === true;
		return false;
	}

	#nightId(): string | null {
		return this.#store.room?.nightId || null;
	}

	#singerId(): string | null {
		return this.#store.me?.singerId || null;
	}

	async #http(q: HttpOp) {
		const res = await request(q.path, {
			method: q.method,
			headers: { 'idempotency-key': q.opId },
			body: JSON.stringify(q.body)
		});
		if (res.ok) this.#unqueue(q.opId);
		return res;
	}

	/** Another tab wrote the queue (the layout's `storage` event, #4188). It wrote from its own view, which may not
	 *  have had this tab's latest ops yet: any of them now missing, and not taken off by some tab, go back on. */
	storageChanged(): void {
		const done = new Set(this.#list<OpId>(DONE_KEY));
		for (const opId of done) this.#mine.delete(opId);
		const list = this.#queued();
		const missing = [...this.#mine.values()].filter((m) => !list.some((q) => q.opId === m.opId));
		if (missing.length) this.#save([...list, ...missing]);
	}

	#list<T>(key: string): T[] {
		try {
			const raw = this.#storage?.getItem(key);
			const list: unknown = raw ? JSON.parse(raw) : [];
			return Array.isArray(list) ? (list as T[]) : [];
		} catch {
			return [];
		}
	}

	#queued(): QueuedOp[] {
		return this.#list<QueuedOp>(QUEUE_KEY);
	}

	#save(list: QueuedOp[]): void {
		this.#storage?.setItem(QUEUE_KEY, JSON.stringify(list));
	}

	#enqueue(q: QueuedOp): void {
		this.#mine.set(q.opId, q);
		this.#save([...this.#queued(), q]);
	}

	/** Taken off, and kept as done first, so a tab told of the new list already knows they aren't lost. */
	#unqueue(...opIds: OpId[]): void {
		for (const opId of opIds) this.#mine.delete(opId);
		const list = this.#queued();
		const rest = list.filter((q) => !opIds.includes(q.opId));
		if (rest.length === list.length) return;
		const gone = list.filter((q) => opIds.includes(q.opId)).map((q) => q.opId);
		this.#storage?.setItem(DONE_KEY, JSON.stringify([...this.#list<OpId>(DONE_KEY), ...gone].slice(-DONE_KEPT)));
		this.#save(rest);
	}
}
