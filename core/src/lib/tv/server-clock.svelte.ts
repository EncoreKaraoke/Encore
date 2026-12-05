// The new TV's view of core's clock (#2771): `tv:ping` / `tv:pong` keep a `ClockOffset` (copy-clock.ts), so every
// screen on the page reads one time, and two TVs agree on a time the server set (T-12's reel, T-03's countdown, T-04's
// line). A burst of 5 pings a quarter-second apart at the start, then one every 30 s, as the old TV's copies do.
import type { ClientEvent } from '$lib/contract';
import { ClockOffset } from './copy-clock';

export const PING_BURST = 5;
export const PING_BURST_GAP_MS = 250;
export const PING_EVERY_MS = 30_000;

export interface ServerClockDeps {
	/** This page's wall clock, ms; the same clock `t0` is read on. */
	now: () => number;
	setTimeout: (fn: () => void, ms: number) => unknown;
	clearTimeout: (id: unknown) => void;
}

const browser: ServerClockDeps = {
	now: () => Date.now(),
	setTimeout: (fn, ms) => setTimeout(fn, ms),
	clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>)
};

export function createServerClock(deps: ServerClockDeps = browser) {
	const samples = new ClockOffset();
	const coreSamples = new ClockOffset();
	// Reactive, so a screen timed off the server re-reads once the first pong lands.
	let offset = $state<number | null>(null);
	let timer: unknown = null;

	return {
		/** Core's clock minus this page's, ms; null until the first pong. */
		get offsetMs(): number | null {
			return offset;
		},
		/** Core's time now, ms: this page's clock until the first pong, then corrected by the offset. */
		now(): number {
			return deps.now() + (offset ?? 0);
		},
		/** Starts pinging through `send`; returns the stop. A start while running restarts the burst. */
		start(send: (e: Extract<ClientEvent, { type: 'tv:ping' }>) => void): () => void {
			if (timer !== null) deps.clearTimeout(timer);
			let sent = 0;
			const ping = () => {
				send({ type: 'tv:ping', t0: deps.now() });
				sent++;
				timer = deps.setTimeout(ping, sent < PING_BURST ? PING_BURST_GAP_MS : PING_EVERY_MS);
			};
			ping();
			return () => {
				if (timer !== null) deps.clearTimeout(timer);
				timer = null;
			};
		},
		/** Core's monotonic clock now, ms: the one `tv:clock`'s `serverAt` is on (T-14's copy clock). */
		core(): number {
			return deps.now() + (coreSamples.offsetMs ?? offset ?? 0);
		},
		/** A `tv:pong`'s `t0` and `wallAt` (core's wall clock, the one its deadlines are on): one more sample; the
		 *  least-queued of the last 8 sets the offset. `serverAt` (its monotonic clock) keeps `core()`'s. */
		pong(t0: number, wallAt: number, serverAt?: number): void {
			const t1 = deps.now();
			samples.add(t0, wallAt, t1);
			if (serverAt !== undefined) coreSamples.add(t0, serverAt, t1);
			offset = samples.offsetMs;
		}
	};
}

/** The new TV page's one server clock. */
export const serverClock = createServerClock();
