// The phone's own ops kept in localStorage while offline (AR-23, AR-23c), for OpQueue to replay. Several tabs share
// the one list, so each write reads it fresh, and the opIds taken off are kept as done for the others (#4188).
import type { OpId, RoomOp } from '../contract';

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

export const QUEUE_KEY = 'enc-ops';
/** The opIds last taken off the queue, so another tab doesn't put them back (#4188). */
export const DONE_KEY = 'enc-ops-done';
const DONE_KEPT = 100;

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

export class OpStore {
	#storage: Store | null;
	/** The ops this tab queued that no tab has taken off yet: another tab writing from a stale view may drop them. */
	#mine = new Map<OpId, QueuedOp>();

	constructor(storage: Store | null) {
		this.#storage = storage;
	}

	queued(): QueuedOp[] {
		return this.#list<QueuedOp>(QUEUE_KEY);
	}

	enqueue(q: QueuedOp): void {
		this.#mine.set(q.opId, q);
		this.#save([...this.queued(), q]);
	}

	/** Taken off, and kept as done first, so a tab told of the new list already knows they aren't lost. */
	unqueue(...opIds: OpId[]): void {
		for (const opId of opIds) this.#mine.delete(opId);
		const list = this.queued();
		const rest = list.filter((q) => !opIds.includes(q.opId));
		if (rest.length === list.length) return;
		const gone = list.filter((q) => opIds.includes(q.opId)).map((q) => q.opId);
		this.#storage?.setItem(DONE_KEY, JSON.stringify([...this.#list<OpId>(DONE_KEY), ...gone].slice(-DONE_KEPT)));
		this.#save(rest);
	}

	/** Another tab wrote the queue (the layout's `storage` event, #4188). It wrote from its own view, which may not
	 *  have had this tab's latest ops yet: any of them now missing, and not taken off by some tab, go back on. */
	storageChanged(): void {
		const done = new Set(this.#list<OpId>(DONE_KEY));
		for (const opId of done) this.#mine.delete(opId);
		const list = this.queued();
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

	#save(list: QueuedOp[]): void {
		this.#storage?.setItem(QUEUE_KEY, JSON.stringify(list));
	}
}
