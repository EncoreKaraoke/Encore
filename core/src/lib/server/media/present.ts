// Before a song is published as ready, core checks that it can serve every stem the worker reported, so a ref for a
// file nobody wrote never reaches the TV as a 404 on a "ready" song (p5-process-lifecycle's known defect).
// Relative imports only: server.ts reaches this.

import type { MediaStore } from './store';
import { toRelativeKey } from './paths';

/** The whole check's bound: an object store's read after a write can lag, so a miss is asked again until this. */
export const PRESENT_BOUND_MS = 2_000;
/** The pauses between asks of a ref still missing, the last repeated until the bound. */
const PAUSES_MS = [100, 250, 500];
/** An ask that hasn't answered in the time left (at least this, so the ask at the bound gets its turn) counts as
 *  the store erroring: Bun's S3 `exists()` has no timeout of its own, and a hung call would hold the completion. */
const ASK_FLOOR_MS = 250;

/** `ask`, or a throw once `ms` pass without an answer. */
function answerWithin<T>(ask: Promise<T>, ms: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new Error('exists() did not answer')), ms);
	});
	return Promise.race([ask, late]).finally(() => clearTimeout(timer));
}

/** `missing`: a ref the store answered "no" for until the bound. `unknown`: the store could not answer (it threw or
 *  hung), which is no proof the file is gone, so nothing is refused for it. The whole check takes at most the bound
 *  plus one `ASK_FLOOR_MS`. */
export type Presence = 'present' | 'missing' | 'unknown';

export async function artifactsPresent(
	store: Pick<MediaStore, 'exists'>,
	refs: readonly (string | undefined)[],
	{
		boundMs = PRESENT_BOUND_MS,
		now = () => Date.now(),
		sleep = (ms: number) => Bun.sleep(ms)
	}: { boundMs?: number; now?: () => number; sleep?: (ms: number) => Promise<unknown> } = {}
): Promise<Presence> {
	let left = [...new Set(refs.map((r) => toRelativeKey(r)).filter((k): k is string => !!k))];
	const deadline = now() + boundMs;
	for (let ask = 0; ; ask++) {
		// Only the last ask decides: a store that threw once and then answered "no" has the file missing.
		let errored = false;
		const within = Math.max(deadline - now(), ASK_FLOOR_MS);
		const answers = await Promise.all(
			left.map((k) =>
				answerWithin(store.exists(k), within).then(
					(yes) => ({ k, yes }),
					() => ((errored = true), { k, yes: false })
				)
			)
		);
		left = answers.filter((a) => !a.yes).map((a) => a.k);
		if (!left.length) return 'present';
		const pause = Math.min(PAUSES_MS[Math.min(ask, PAUSES_MS.length - 1)]!, deadline - now());
		if (pause <= 0) return errored ? 'unknown' : 'missing';
		await sleep(pause);
	}
}
