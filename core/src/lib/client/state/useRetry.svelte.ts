// S-09's retry schedule (01 AR-25): 0.5 s, 1 s, 2 s, 4 s, then every 8 s, ±20 % jitter, forever; at once when the
// phone comes back online or the page becomes visible.
const STEPS_MS = [500, 1_000, 2_000, 4_000];
const THEN_MS = 8_000;
const JITTER = 0.2;

/** The wait before try number `attempt` (0-based) after a failure. */
export function retryDelayMs(attempt: number, random: () => number = Math.random): number {
	const base = STEPS_MS[attempt] ?? THEN_MS;
	return Math.round(base * (1 - JITTER + 2 * JITTER * random()));
}

/** Calls `tryOnce` until it answers true, one call at a time. `tries` counts the calls made so far. */
export class RetryLoop {
	tries = $state(0);
	#timer: ReturnType<typeof setTimeout> | null = null;
	#done = false;
	#inFlight = false;
	#nudged = false;
	readonly #tryOnce: () => Promise<boolean>;

	constructor(tryOnce: () => Promise<boolean>) {
		this.#tryOnce = tryOnce;
	}

	/** Try now. During a try, the nudge is kept: if that try fails, the next one starts at once. */
	run = async (): Promise<void> => {
		if (this.#done) return;
		if (this.#inFlight) {
			this.#nudged = true;
			return;
		}
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		this.#inFlight = true;
		this.#nudged = false;
		const attempt = this.tries++;
		const ok = await this.#tryOnce().catch(() => false);
		this.#inFlight = false;
		if (ok) this.#done = true;
		else if (this.#done) return;
		else if (this.#nudged) void this.run();
		else this.#timer = setTimeout(this.run, retryDelayMs(attempt));
	};

	stop(): void {
		this.#done = true;
		if (this.#timer) clearTimeout(this.#timer);
	}
}

/** @knipignore Built ahead (C16, S-09): the first caller is the shared-states switch PR, #2000. */
export function useRetry(tryOnce: () => Promise<boolean>): { readonly tries: number } {
	const loop = new RetryLoop(tryOnce);
	const now = () => {
		if (document.visibilityState === 'visible') void loop.run();
	};

	$effect(() => {
		void loop.run();
		addEventListener('online', now);
		document.addEventListener('visibilitychange', now);
		return () => {
			loop.stop();
			removeEventListener('online', now);
			document.removeEventListener('visibilitychange', now);
		};
	});
	return {
		get tries() {
			return loop.tries;
		}
	};
}
