// The room's op ledger (03 D-20): a replayed op with an `opId` already applied changes nothing for 10 min, so a
// phone's offline queue or a lost reply's retry never applies twice.

export const OP_TTL_MS = 10 * 60_000;
/** A flood inside the window cannot grow memory past this; the oldest goes first. */
const MAX_OPS = 4096;
/** One sender's burst evicts only its own oldest entries, never another phone's. */
export const MAX_OPS_PER_SENDER = 512;

export class OpLedger {
	// Insertion order is time order, since an entry is never re-set.
	#at = new Map<string, { at: number; sender: string }>();
	#count = new Map<string, number>();
	#now: () => number;
	constructor(now: () => number) {
		this.#now = now;
	}

	#drop(id: string): void {
		const sender = this.#at.get(id)!.sender;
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
		if ((this.#count.get(sender) ?? 0) >= MAX_OPS_PER_SENDER) {
			for (const [id, e] of this.#at) {
				if (e.sender !== sender) continue;
				this.#drop(id);
				break;
			}
		}
		this.#at.set(opId, { at: this.#now(), sender });
		this.#count.set(sender, (this.#count.get(sender) ?? 0) + 1);
		if (this.#at.size > MAX_OPS) this.#drop(this.#at.keys().next().value!);
		return false;
	}
}

/** D-08, ruling R3: the first `ack` each applied op got, so a replay of that `opId` gets the same answer back (the
 *  same `rev`, the same Undo token) for the ledger's 10 min. Only acks are kept: a refused op may be sent again. */
export class AckMemo<A> {
	// Insertion order is time order, since an entry is never re-set.
	#acks = new Map<string, { at: number; ack: A; sender: string }>();
	#count = new Map<string, number>();
	#now: () => number;
	constructor(now: () => number) {
		this.#now = now;
	}

	#drop(id: string): void {
		const sender = this.#acks.get(id)!.sender;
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

	/** Keeps the first ack only. As the ledger: one sender's flood drops only its own oldest answer, never another
	 *  phone's, and past the ledger's own size the oldest of all goes. */
	set(opId: string, ack: A, sender = ''): void {
		if (this.#acks.has(opId)) return;
		if ((this.#count.get(sender) ?? 0) >= MAX_OPS_PER_SENDER) {
			for (const [id, e] of this.#acks) {
				if (e.sender !== sender) continue;
				this.#drop(id);
				break;
			}
		}
		this.#acks.set(opId, { at: this.#now(), ack, sender });
		this.#count.set(sender, (this.#count.get(sender) ?? 0) + 1);
		if (this.#acks.size > MAX_OPS) this.#drop(this.#acks.keys().next().value!);
	}
}
