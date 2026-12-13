// #5463: TvApp's own timers, out of the component: T-16's outage clock (TVS-06) and a one-shot the page's test tone
// and scene swap use. Each is a timeout, never a fast interval.
import { OFFLINE_SCREEN_MS } from './screen-of';
import type { TvChannelStore } from '$lib/party/client';

type Timer = ReturnType<typeof setTimeout>;

export interface Timers {
	now: () => number;
	setTimeout: (fn: () => void, ms: number) => Timer;
	clearTimeout: (t: Timer) => void;
}

const real: Timers = {
	now: () => Date.now(),
	setTimeout: (fn, ms) => setTimeout(fn, ms),
	clearTimeout: (t) => clearTimeout(t)
};

/** TVS-06: how long the socket has been off, told once past T-16's threshold. `down` keeps when it went off, so a
 *  `reconnecting` → `offline` flip (the window's `offline`) is the same outage and keeps T-16's 3 s from the drop
 *  (AT-1). `full` (T-15) is closed on purpose, not a lost connection. Returns the pending timer's cancel. */
export function watchOutage(
	c: TvChannelStore['connection'],
	down: { since: number | null },
	set: (ms: number) => void,
	t: Timers = real
): (() => void) | undefined {
	if (c === 'online' || c === 'connecting' || c === 'full') {
		down.since = null;
		return void set(0);
	}
	const since = (down.since ??= t.now());
	const id = t.setTimeout(() => set(t.now() - since), Math.max(0, since + OFFLINE_SCREEN_MS + 1 - t.now()));
	return () => t.clearTimeout(id);
}

/** One pending timeout at a time: a new `set` or a `clear` drops the one before. */
export class OneShot {
	readonly #t: Timers;
	#id: Timer | undefined;
	constructor(t: Timers = real) {
		this.#t = t;
	}
	set(ms: number, fn: () => void): void {
		this.clear();
		this.#id = this.#t.setTimeout(fn, ms);
	}
	clear(): void {
		if (this.#id !== undefined) this.#t.clearTimeout(this.#id);
		this.#id = undefined;
	}
}
