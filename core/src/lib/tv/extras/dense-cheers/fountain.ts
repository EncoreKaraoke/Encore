// D-48 `dense-cheers` (04 §12.1, DL-BLD-51, ENC-TVX-103): the cheer fountain's rules. Up to 6 chips in flight, in
// at most 2 groups (the two cheer slots), each group up to 4 chips that move as one element; a group leaves only once
// the one before it has cleared its own height, so two never overlap on the way up. Pure; Fountain.svelte draws it.

/** Chips in one group, and in flight at once (≤ 8 reaction elements with the 2 groups, 04 §8). */
export const GROUP_MAX = 4;
export const IN_FLIGHT_MAX = 6;
/** A burst's chips gather this long before a group leaves, so a burst rises as one spray. */
export const GATHER_MS = 250;

/** How many chips the next group takes: what waits, up to a group, within what may be in flight (`max`, the Android
 *  shell's debug build's `dbg.reactionsCap` when it sets one, #2204). */
export function groupSize(waiting: number, inFlight: number, max = IN_FLIGHT_MAX): number {
	return Math.max(0, Math.min(GROUP_MAX, max - inFlight, waiting));
}

/** Ms until a group rising at one constant speed (`travelPx` over `riseMs`) has cleared its own height and `gapPx`,
 *  so the next may leave behind it. */
export function clearMs(groupPx: number, gapPx: number, travelPx: number, riseMs: number): number {
	if (travelPx <= 0) return riseMs;
	return Math.min(riseMs, ((groupPx + gapPx) * riseMs) / travelPx);
}

/** A group's one flight, `transform` and `opacity` only: it fades in `startPx` below its place, rises `travelPx` at
 *  one speed (linear) and fades out at the top. */
export function groupKeyframes(travelPx: number, startPx: number): Keyframe[] {
	const from = Math.round(startPx);
	const to = Math.round(startPx - Math.max(0, travelPx));
	return [
		{ transform: `translateY(${from}px)`, opacity: 0 },
		{ opacity: 1, offset: 0.12 },
		{ opacity: 1, offset: 0.7 },
		{ transform: `translateY(${to}px)`, opacity: 0 }
	];
}
