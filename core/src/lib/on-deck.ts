// On deck's pure decisions, out of any page so a bun test can reach them: Not yet's target (the server's
// `line.let-others-first`) and the minutes-left phrase. The new phone's bump notice is `$lib/client/turn/deck-bump`.

import type { QueueEntry } from '$lib/contract';

/**
 * Where "Not yet" moves `id` (an index into the whole QUEUED list, for `line.let-others-first`), and who goes first instead —
 * or null, which HIDES the button. The singer let through is the next one whose song can actually play: stepping
 * behind a song still cooking would leave this entry next anyway. The op (`letThroughTo`) moves this entry AND my
 * picks between it and the target behind the target, so my next pick cannot slide into the turn instead.
 */
export function notYetTarget(
	queued: QueueEntry[],
	id: string,
	playable: (e: QueueEntry) => boolean
): { toIdx: number; singerId: string } | null {
	const from = queued.findIndex((e) => e.id === id);
	const me = queued[from];
	if (!me || me.deferred) return null;
	const toIdx = queued.findIndex((e, i) => i > from && e.singerId !== me.singerId && playable(e));
	return toIdx < 0 ? null : { toIdx, singerId: queued[toIdx]!.singerId };
}

/** "~2 min" until the current song ends; null when its length is unknown. */
export function minutesLeft(remainSec: number | null): string | null {
	if (remainSec === null) return null;
	return remainSec < 60 ? 'under a minute' : `~${Math.round(remainSec / 60)} min`;
}
