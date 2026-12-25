// ENC-NGNOW-004 (now.md, #5906): which of your turn's states Now shows above the line. The shapes are the band's
// (`bandShapeOf`, from /turn's own `resolveTurnScreen`), so Now, the band and /turn never disagree; `upafter` is the
// server's `me.upAfter` (#6237): your turn starts once the song playing ends. Pure, so every row is unit-tested.
import type { BandShape } from '$lib/client/wide/band-shape';

export type NowTurn = BandShape | 'upafter';

/** NG-037 splits "a song plays; you're next" (I'm ready) from "your turn is starting after it": the server tells the
 *  next turn for the whole song before it (#6237), so the turn "starts" in that song's last this many seconds.
 *  Self-ruled per RoT: the spec draws 0:12 and gives no number. */
export const UP_AFTER_SEC = 30;

/** The song on stage's seconds left when your turn starts after it (`me.upAfter` names it, and it's near its end);
 *  else null. Whole seconds, rounded up, so Now and the mini-player cut over on the same tick. */
export function upAfterLeft(
	upAfter: { afterTurnId: string } | null | undefined,
	now: { turnId: string } | null | undefined,
	leftSec: number
): number | null {
	const left = Math.ceil(leftSec);
	if (!upAfter || !now || upAfter.afterTurnId !== now.turnId || left > UP_AFTER_SEC) return null;
	return Math.max(0, left);
}

/** "You're up after this" only while the song it names nears its end, and never over your own turn on stage. */
export function nowTurnOf(shape: BandShape, upAfterSec: number | null): NowTurn {
	if (upAfterSec === null) return shape;
	return shape === 'up' || shape === 'singing' || shape === 'failed' ? shape : 'upafter';
}

/** The states Now leads with your turn's card; the others keep the song on stage first. */
export const nowTurnCard = (s: NowTurn): boolean =>
	s === 'next' || s === 'prep' || s === 'upafter' || s === 'up' || s === 'failed' || s === 'after';
