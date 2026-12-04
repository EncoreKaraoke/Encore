// The TV drops a notice at its own `expiresAt` (03 D-21, R23), with no frame from the server: the server only prunes the
// held list on its next change. Pure, so the stage and its tests read the same rule. Which notice shows is
// `notices/queue.ts`'s `noticeAt`.
import type { TvNoticeView } from '$lib/party/types';

/** Ms from `now` until the next of them expires, or null when none is left to expire. */
export function nextExpiryIn(notices: readonly TvNoticeView[], now: number): number | null {
	const ends = notices.map((n) => Date.parse(n.expiresAt) - now).filter((ms) => ms > 0);
	return ends.length ? Math.min(...ends) : null;
}
