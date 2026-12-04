// WHAT A LEAVE WOULD COST: a count badge and a short line (#1468). Pure and DOM-free, because the sentence IS the statement the guest acts on:
// leaving clears the cookie and forgets the singer, so there is no undo and the price has to be named before it is paid.
//
// IT IS A MODULE RATHER THAN AN INLINE $derived so the UNKNOWN arm is assertable — `bun test` mounts no components —
// and the unknown arm is the whole reason this exists. The confirm used to read `leaveCost?.queuedCount ?? 0`, so a
// cost that had not answered yet rendered as a confident zero: "You have no songs queued" over three queued songs,
// with "Yes, leave" already tappable. On a failed GET that claim was permanent rather than a flicker, and because
// `role="alertdialog"` announces its description AT MOUNT and the description is not a live region, the screen-reader
// path heard the zero on every single open — at any latency — and never heard the correction.

/** What a leave would remove. D-35 deleted GET /api/leave; `legacyLeaveCost` counts it from the line the phone holds. */
export interface LeaveCost {
	/** How many entries `removableOnLeave` would delete. It EXCLUDES the playing entry, which is why `hasPlaying` is
	 * a separate fact rather than part of this number. */
	queuedCount: number;
	hasPlaying: boolean;
}

/**
 * The count as a badge (#1468): "1 song", "3 songs". `null` when there is nothing to show: an unknown cost (the fetch
 * has not answered, and that is NOT zero) or a known zero.
 */
export function leaveCostBadge(cost: LeaveCost | null): string | null {
	if (cost === null || cost.queuedCount === 0) return null;
	return cost.queuedCount === 1 ? '1 song' : `${cost.queuedCount} songs`;
}

/**
 * The short line beside the badge, and no number at all when the count is unknown. The unknown arm asserts nothing
 * the arriving number could contradict, so the confirm never has to wait on the GET: disabling it until the cost
 * lands would trap a guest whose fetch never answers inside the room they are trying to leave.
 */
export function leaveCostSentence(cost: LeaveCost | null): string {
	if (cost === null) return "Your queued songs are removed, and you'll need to rejoin to sing.";
	return cost.queuedCount === 0 ? "You'll need to rejoin to sing." : "removed. You'll need to rejoin to sing.";
}
