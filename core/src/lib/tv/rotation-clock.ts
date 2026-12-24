// SHARED §8.4 (TVS-25, TVS-26, TV-30): the new TV's timers that are not frames. Holds (a notice to its `expiresAt`, the
// 4 s code refresh, a 2 s flourish) are deadlines. Everything stops on hidden; on visible the holds re-arm from their
// deadlines, not from 0 (TV-43, TVS-34). T-02's 6 s rotator went with the lobby rotations (#6057).

/** The holds the spec names (TV-30). A notice or band holds to the server's `expiresAt` (5 s, R23), not a constant. */
export const TV_HOLD_MS = { codeRefresh: 4_000, joinFlourish: 2_000, connectedAgain: 2_000 } as const;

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
	readonly #holds = new Set<Hold>();
	#paused = false;

	constructor(timers: ClockTimers = realTimers) {
		this.#t = timers;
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
		for (const h of this.#holds) {
			if (h.timer !== null) this.#t.clearTimeout(h.timer);
			h.timer = null;
		}
	}

	/** Visible again: holds re-arm to their deadlines (one already past fires now). */
	resume(): void {
		if (!this.#paused) return;
		this.#paused = false;
		for (const h of this.#holds) this.#armHold(h);
	}

	/** For tests: holds waiting. */
	stats(): { holds: number } {
		return { holds: this.#holds.size };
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

/** The page's one clock. */
export const tvClock = new RotationClock();
