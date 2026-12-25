// ENC-NGNOW-004 (now.md, #5906): which of your turn's states Now shows above the line. The shapes are the band's
// (`bandShapeOf`, from /turn's own `resolveTurnScreen`), so Now, the band and /turn never disagree; `upafter` is the
// server's `me.upAfter` (#6237): your turn starts once the song playing ends. Pure, so every row is unit-tested.
import type { BandShape } from '$lib/client/wide/band-shape';

export type NowTurn = BandShape | 'upafter';

/** "You're up after this" only while the song it names still plays, and never over your own turn on stage. */
export function nowTurnOf(
	shape: BandShape,
	upAfter: { afterTurnId: string } | null | undefined,
	nowTurnId: string | undefined
): NowTurn {
	if (!upAfter || !nowTurnId || upAfter.afterTurnId !== nowTurnId) return shape;
	return shape === 'up' || shape === 'singing' || shape === 'failed' ? shape : 'upafter';
}

/** The states Now leads with your turn's card; the others keep the song on stage first. */
export const nowTurnCard = (s: NowTurn): boolean =>
	s === 'next' || s === 'prep' || s === 'upafter' || s === 'up' || s === 'failed';
