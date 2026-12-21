// PartyClient's four timeouts, one per slot: arming a slot cancels the one it held. A test passes its own pair.
import type { ChannelOptions } from './client-types';

export type TimerSlot = 'retry' | 'hb' | 'live' | 'dial';
const TIMER_SLOTS: readonly TimerSlot[] = ['retry', 'hb', 'live', 'dial'];
/** Arms one timeout; the answer cancels it. */
type Schedule = (fn: () => void, ms: number) => () => void;

/** The page's own timers, or a test's pair: each id goes back to the clear that belongs with it. */
function scheduleOf({ setTimeoutFn: set, clearTimeoutFn: clear }: ChannelOptions): Schedule {
	if (!set)
		return (fn, ms) => {
			const id = setTimeout(fn, ms);
			return () => clearTimeout(id);
		};
	return (fn, ms) => {
		const id = set(fn, ms);
		return () => clear?.(id);
	};
}

export class SocketTimers {
	#schedule: Schedule;
	#timers: Record<TimerSlot, (() => void) | null> = { retry: null, hb: null, live: null, dial: null };

	constructor(o: Pick<ChannelOptions, 'setTimeoutFn' | 'clearTimeoutFn'>) {
		this.#schedule = scheduleOf(o);
	}

	arm(which: TimerSlot, ms: number, fn: () => void): void {
		this.disarm(which);
		this.#timers[which] = this.#schedule(fn, ms);
	}

	disarm(which: TimerSlot): void {
		this.#timers[which]?.();
		this.#timers[which] = null;
	}

	clear(): void {
		for (const k of TIMER_SLOTS) this.disarm(k);
	}
}
