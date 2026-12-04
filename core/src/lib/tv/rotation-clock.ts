// SHARED §8.4 (TVS-25, TVS-26, TV-16, TV-30): the new TV's timers that are not frames. One `setTimeout` chain of 6 s
// advances ONE rotator a tick, alternating slot `a` (ideas / Up for grabs / crate) and `b` (the ticker), so two never
// change together; and holds (a notice to its `expiresAt`, the 4 s code refresh, a 2 s flourish) are deadlines.
// Everything stops on hidden; on visible the holds re-arm from their deadlines, not from 0 (TV-43, TVS-34).

export type RotatorSlot = 'a' | 'b';

/** The holds the spec names (TV-30). A notice or band holds to the server's `expiresAt` (5 s, R23), not a constant. */
export const TV_HOLD_MS = { rotation: 6_000, codeRefresh: 4_000, joinFlourish: 2_000, connectedAgain: 2_000 } as const;

/** setTimeout's ceiling: a longer delay overflows and fires at once, so a later deadline re-arms on the way. */
const MAX_TIMER_MS = 2 ** 31 - 1;

type Timer = ReturnType<typeof setTimeout>;

export interface ClockTimers {
	now: () => number;
	setTimeout: (fn: () => void, ms: number) => Timer;
	clearTimeout: (t: Timer) => void;
}

interface Hold {
	at: number;
	fn: () => void;
	timer: Timer | null;
}

const realTimers: ClockTimers = {
	now: () => Date.now(),
	setTimeout: (fn, ms) => setTimeout(fn, ms),
	clearTimeout: (t) => clearTimeout(t)
};

export class RotationClock {
	readonly #t: ClockTimers;
	readonly #rotators: Record<RotatorSlot, Set<() => void>> = { a: new Set(), b: new Set() };
	readonly #holds = new Set<Hold>();
	#next: RotatorSlot = 'a';
	#tick: Timer | null = null;
	#paused = false;

	constructor(timers: ClockTimers = realTimers) {
		this.#t = timers;
	}

	/** A rotator in `slot` advances on that slot's ticks; returns its unsubscribe. The chain runs while any is left. */
	onRotate(slot: RotatorSlot, advance: () => void): () => void {
		this.#rotators[slot].add(advance);
		this.#arm();
		return () => {
			this.#rotators[slot].delete(advance);
			if (!this.#rotating()) this.#disarm();
		};
	}

	/** Call `fn` once, `ms` from now; returns its cancel. */
	hold(ms: number, fn: () => void): () => void {
		return this.holdUntil(this.#t.now() + ms, fn);
	}

	/** Call `fn` once at `at` (epoch ms, e.g. a notice's `expiresAt`); a past `at` fires on the next turn. */
	holdUntil(at: number, fn: () => void): () => void {
		const h: Hold = { at, fn, timer: null };
		this.#holds.add(h);
		if (!this.#paused) this.#armHold(h);
		return () => {
			if (h.timer !== null) this.#t.clearTimeout(h.timer);
			this.#holds.delete(h);
		};
	}

	/** Hidden or `pagehide` (TV-43): no timer stays armed. */
	pause(): void {
		this.#paused = true;
		this.#disarm();
		for (const h of this.#holds) {
			if (h.timer !== null) this.#t.clearTimeout(h.timer);
			h.timer = null;
		}
	}

	/** Visible again: holds re-arm to their deadlines (one already past fires now); the rotation waits a full 6 s. */
	resume(): void {
		if (!this.#paused) return;
		this.#paused = false;
		for (const h of this.#holds) this.#armHold(h);
		this.#arm();
	}

	/** For tests: rotators registered, holds waiting, and whether the 6 s chain is armed. */
	stats(): { rotators: number; holds: number; rotating: boolean } {
		const rotators = this.#rotators.a.size + this.#rotators.b.size;
		return { rotators, holds: this.#holds.size, rotating: this.#tick !== null };
	}

	#rotating(): boolean {
		return this.#rotators.a.size + this.#rotators.b.size > 0;
	}

	#arm(): void {
		if (this.#tick !== null || this.#paused || !this.#rotating()) return;
		this.#tick = this.#t.setTimeout(() => {
			this.#tick = null;
			this.#advance();
			this.#arm();
		}, TV_HOLD_MS.rotation);
	}

	#disarm(): void {
		if (this.#tick !== null) this.#t.clearTimeout(this.#tick);
		this.#tick = null;
	}

	/** One slot a tick, alternating; a slot with no rotator gives its tick to the other, so something always moves. */
	#advance(): void {
		const other: RotatorSlot = this.#next === 'a' ? 'b' : 'a';
		const slot = this.#rotators[this.#next].size > 0 ? this.#next : other;
		this.#next = slot === 'a' ? 'b' : 'a';
		for (const advance of [...this.#rotators[slot]]) advance();
	}

	#armHold(h: Hold): void {
		const ms = Math.min(Math.max(0, h.at - this.#t.now()), MAX_TIMER_MS);
		h.timer = this.#t.setTimeout(() => {
			if (this.#t.now() < h.at) return this.#armHold(h); // a deadline past the ceiling (or an early timer)
			this.#holds.delete(h);
			h.fn();
		}, ms);
	}
}

/** The page's one rotation clock. */
export const tvClock = new RotationClock();
