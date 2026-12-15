// The room's op ledger (03 D-20): a replayed op with an `opId` already applied changes nothing for 10 min, so a
// phone's offline queue or a lost reply's retry never applies twice.

export const OP_TTL_MS = 10 * 60_000;
/** A flood inside the window cannot grow memory past this; the oldest goes first. */
const MAX_OPS = 4096;
/** One sender's burst evicts only its own oldest entries, never another phone's. */
export const MAX_OPS_PER_SENDER = 512;

/** Who loses an entry when one must go: `sender` itself at its own cap, else, past the shared cap, the sender holding
 *  the most. Either way its oldest goes, so a phone under its own cap never loses one to others' floods (#4603). */
function evictee(count: Map<string, number>, size: number, sender: string): string | null {
	if ((count.get(sender) ?? 0) >= MAX_OPS_PER_SENDER) return sender;
	if (size < MAX_OPS) return null;
	let top = sender;
	for (const [s, n] of count) if (n > (count.get(top) ?? 0)) top = s;
	return top;
}

function oldestOf(entries: Map<string, { sender: string }>, sender: string): string | undefined {
	for (const [id, e] of entries) if (e.sender === sender) return id;
}

/** Where the entries outlive the process (`op_ledger`, #5228): a phone resends an op it heard no answer to after core
 *  restarts, and the restarted core must know it was applied. Absent, the window is this process's only. */
export interface OpStore {
	/** The entries newer than `since`, oldest first; older ones are deleted. */
	load(since: number): { id: string; at: number; sender: string; ack: string | null }[];
	put(id: string, at: number, sender: string, ack: string | null): void;
	drop(id: string): void;
}

/** Seeds a map from the store: its rows are in time order, as the map's insertion order must be. */
function seed<E extends { sender: string }>(
	store: OpStore | undefined,
	since: number,
	into: Map<string, E>,
	count: Map<string, number>,
	entry: (row: ReturnType<OpStore['load']>[number]) => E | null
): void {
	for (const row of store?.load(since) ?? []) {
		const e = entry(row);
		if (!e) continue;
		into.set(row.id, e);
		count.set(row.sender, (count.get(row.sender) ?? 0) + 1);
	}
}

export class OpLedger {
	// Insertion order is time order, since an entry is never re-set.
	#at = new Map<string, { at: number; sender: string }>();
	#count = new Map<string, number>();
	#now: () => number;
	#store: OpStore | undefined;
	constructor(now: () => number, store?: OpStore) {
		this.#now = now;
		this.#store = store;
		seed(store, now() - OP_TTL_MS, this.#at, this.#count, ({ at, sender }) => ({ at, sender }));
	}

	#drop(id: string): void {
		const sender = this.#at.get(id)!.sender;
		this.#store?.drop(id);
		this.#at.delete(id);
		const n = this.#count.get(sender)! - 1;
		if (n) this.#count.set(sender, n);
		else this.#count.delete(sender);
	}

	#sweep(): void {
		const cut = this.#now() - OP_TTL_MS;
		for (const [id, { at }] of this.#at) {
			if (at > cut) break;
			this.#drop(id);
		}
	}

	/** Seen within the window, without recording: a rejected op must not enter the ledger. */
	has(opId: string): boolean {
		this.#sweep();
		return this.#at.has(opId);
	}

	/** True when this op was already applied; otherwise records it, from `sender`, as applied now. */
	record(opId: string, sender = ''): boolean {
		if (this.has(opId)) return true;
		const who = evictee(this.#count, this.#at.size, sender);
		const gone = who === null ? undefined : oldestOf(this.#at, who);
		if (gone) this.#drop(gone);
		const at = this.#now();
		this.#at.set(opId, { at, sender });
		this.#store?.put(opId, at, sender, null);
		this.#count.set(sender, (this.#count.get(sender) ?? 0) + 1);
		return false;
	}

	/** Takes back a `record` whose command threw (#5740). shortcut: an entry `record` evicted for room stays gone. */
	forget(opId: string): void {
		if (this.#at.has(opId)) this.#drop(opId);
	}
}

/** D-08, ruling R3: the first `ack` each applied op got, so a replay of that `opId` gets the same answer back (the
 *  same `rev`, the same Undo token) for the ledger's 10 min. Only acks are kept: a refused op may be sent again. */
export class AckMemo<A> {
	// Insertion order is time order, since an entry is never re-set.
	#acks = new Map<string, { at: number; ack: A; sender: string }>();
	#count = new Map<string, number>();
	#now: () => number;
	#store: OpStore | undefined;
	/** `store` keeps each ack as JSON, so `A` is a plain frame. `revive` reworks an ack read back from it at boot: what
	 *  a restart voids (an Undo token, whose key was this process's) comes off there (#5278). */
	constructor(now: () => number, store?: OpStore, revive: (ack: A) => A = (ack) => ack) {
		this.#now = now;
		this.#store = store;
		seed(store, now() - OP_TTL_MS, this.#acks, this.#count, ({ at, sender, ack }) => {
			try {
				return { at, sender, ack: revive(JSON.parse(ack ?? '') as A) };
			} catch {
				return null; // a damaged row is no answer: the op is still in the ledger, so it is re-acked plainly
			}
		});
	}

	#drop(id: string): void {
		const sender = this.#acks.get(id)!.sender;
		this.#store?.drop(id);
		this.#acks.delete(id);
		const n = this.#count.get(sender)! - 1;
		if (n) this.#count.set(sender, n);
		else this.#count.delete(sender);
	}

	get(opId: string): A | undefined {
		const cut = this.#now() - OP_TTL_MS;
		for (const [id, { at }] of this.#acks) {
			if (at > cut) break;
			this.#drop(id);
		}
		return this.#acks.get(opId)?.ack;
	}

	/** Keeps the first ack only, evicting as the ledger does (`evictee`). */
	set(opId: string, ack: A, sender = ''): void {
		if (this.#acks.has(opId)) return;
		const who = evictee(this.#count, this.#acks.size, sender);
		const gone = who === null ? undefined : oldestOf(this.#acks, who);
		if (gone) this.#drop(gone);
		const at = this.#now();
		this.#acks.set(opId, { at, ack, sender });
		this.#store?.put(opId, at, sender, JSON.stringify(ack));
		this.#count.set(sender, (this.#count.get(sender) ?? 0) + 1);
	}
}
