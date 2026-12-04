// The room's delta log (03 D-01, API-04): one epoch minted at start, one room-global rev bumped by every broadcast
// delta, and the last RING_SIZE deltas kept so a client that reconnects gets only what it missed.
// See docs/SERVER.md#the-socket-protocol.

import { RING_SIZE } from '../../contract/socket';

export interface Logged<T> {
	rev: number;
	d: T;
	/** Logged while a surprise was hidden or held. Redacting it later against the room's current state could name a
	 *  song that is no longer hidden from anyone because its turn is gone, so a replay that crosses it is a snapshot. */
	secret?: true;
}

/** What a `hello {epoch, rev}` gets: nothing (up to date), the missed deltas in order, or a whole snapshot. */
export type HelloAnswer<T> = { kind: 'none' } | { kind: 'replay'; missed: Logged<T>[] } | { kind: 'snapshot' };

export class DeltaRing<T> {
	readonly epoch: string;
	#rev = 0;
	#ring: Logged<T>[] = [];
	readonly #size: number;

	constructor(epoch: string = crypto.randomUUID(), size = RING_SIZE) {
		this.epoch = epoch;
		this.#size = size;
	}

	get rev(): number {
		return this.#rev;
	}

	/** Logs one broadcast delta, unredacted: each socket's copy is redacted when it is sent or replayed. */
	append(d: T, secret = false): Logged<T> {
		const entry: Logged<T> = secret ? { rev: ++this.#rev, d, secret } : { rev: ++this.#rev, d };
		this.#ring.push(entry);
		if (this.#ring.length > this.#size) this.#ring.shift();
		return entry;
	}

	answer(epoch: string | undefined, rev: number | undefined): HelloAnswer<T> {
		if (epoch !== this.epoch || rev === undefined || rev > this.#rev) return { kind: 'snapshot' };
		if (rev === this.#rev) return { kind: 'none' };
		const oldest = this.#ring[0]?.rev ?? this.#rev + 1;
		if (rev + 1 < oldest) return { kind: 'snapshot' };
		const missed = this.#ring.filter((e) => e.rev > rev);
		return missed.some((e) => e.secret) ? { kind: 'snapshot' } : { kind: 'replay', missed };
	}
}

/** One answer per socket per `windowMs`: a `hello` (up to RING_SIZE deltas, or a snapshot) and a `resync` each cost a
 *  whole room, so a client that asks faster gets one trailing answer at the end of the window, to its latest ask. */
export class SnapshotPacer {
	#last = -Infinity;
	#pending: (() => void) | null = null;
	readonly #now: () => number;
	readonly #schedule: (ms: number, run: () => void) => void;
	readonly #windowMs: number;

	constructor(now: () => number, schedule: (ms: number, run: () => void) => void, windowMs = 1000) {
		this.#now = now;
		this.#schedule = schedule;
		this.#windowMs = windowMs;
	}

	request(send: () => void): void {
		if (this.#pending) {
			this.#pending = send;
			return;
		}
		const wait = this.#last + this.#windowMs - this.#now();
		if (wait <= 0) {
			this.#last = this.#now();
			send();
			return;
		}
		this.#pending = send;
		this.#schedule(wait, () => {
			const run = this.#pending!;
			this.#pending = null;
			this.#last = this.#now();
			run();
		});
	}
}
