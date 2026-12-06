// WHERE THE PLAYHEAD IS, between broadcasts. `positionSec` arrives on a ~4Hz telemetry feed, not per frame, so every
// surface showing elapsed time extrapolates from the last anchor — and three of them used to do that arithmetic
// themselves: the lyrics reel on the TV and two old phone readouts (gone with the old dock and /queue).
//
// NOT under `tv/`, which is where this lived: nothing about it is TV-specific, and the two phone surfaces were the
// ones hand-rolling it. Pure, so it is testable without a clock or a DOM.
//
// THE PAUSED CASE MUST NOT DEPEND ON A RUNNING CLOCK. A rAF- or interval-driven accumulator is the sole keeper of its
// own value, and a backgrounded tab throttles both, so the drawn position decays toward 0 and the reel snaps to line 0.
// Paused is therefore `positionSec` EXACTLY; while playing it extrapolates from the anchor, floored at the anchor, so a
// throttled tick only coarsens the sweep.

export interface LyricsPositionInputs {
	/** Authoritative playback position in seconds, from the player's telemetry (the anchor). */
	positionSec: number;
	/** Whether the transport is actually advancing right now (see `lyricsAdvancing`). */
	playing: boolean;
	/** Wall clock (ms) captured WHEN `positionSec` was last anchored. Only consulted while playing. */
	anchoredAtMs: number;
	/** Current wall-clock reading (ms). Only consulted while playing. */
	nowMs: number;
}

/** The elapsed term is floored at 0, so a backwards clock cannot draw behind the anchor. */
export function drawPosition(inp: LyricsPositionInputs): number {
	if (!inp.playing) return inp.positionSec;
	const elapsedSec = Math.max(0, (inp.nowMs - inp.anchoredAtMs) / 1000);
	return inp.positionSec + elapsedSec;
}
