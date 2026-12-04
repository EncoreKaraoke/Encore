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

/** Calls `tryOnce` until it answers true. `tries` counts the calls made so far. */
export function useRetry(tryOnce: () => Promise<boolean>): { readonly tries: number } {
	let tries = $state(0);
	let timer: ReturnType<typeof setTimeout> | null = null;
	let done = false;

	const run = async () => {
		if (done) return;
		if (timer) clearTimeout(timer);
		timer = null;
		const attempt = tries++;
		const ok = await tryOnce().catch(() => false);
		if (ok) done = true;
		else if (!done && !timer) timer = setTimeout(run, retryDelayMs(attempt));
	};
	const now = () => {
		if (document.visibilityState === 'visible') void run();
	};

	$effect(() => {
		void run();
		addEventListener('online', now);
		document.addEventListener('visibilitychange', now);
		return () => {
			done = true;
			if (timer) clearTimeout(timer);
			removeEventListener('online', now);
			document.removeEventListener('visibilitychange', now);
		};
	});
	return {
		get tries() {
			return tries;
		}
	};
}
