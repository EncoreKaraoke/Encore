// ENC-NGW-004 (wide.md "The band is the turn"): which shape the canvas's band takes. The turn screens are /turn's own
// (`resolveTurnScreen`), so the band and the phone's /turn never disagree on whose turn it is. Pure, so every row is
// unit-tested.
import type { TurnScreen } from '$lib/client/turn/turnState';

export type BandShape = 'rest' | 'next' | 'prep' | 'up' | 'singing' | 'failed' | 'after' | 'out';

export interface BandFacts {
	/** /turn's screen, with no after-song memo (the band's "Nice one" is `justSang`). */
	screen: TurnScreen;
	/** The deck turn's song is still being made (On deck's `preparing`). */
	preparing: boolean;
	/** Your song just ended and the next one plays (NG-037's "Nice one"). */
	justSang: boolean;
	/** You stepped out: your songs are kept, none is in the line (`isOut`). */
	out: boolean;
}

/** The turn on stage and the deck come first; after your song, out of the line, else the band at rest. */
export function bandShapeOf(f: BandFacts): BandShape {
	switch (f.screen) {
		case 'up':
		case 'partner':
			return 'up';
		case 'singing':
			return 'singing';
		case 'failed':
		case 'failed-off':
		case 'cant':
			return 'failed';
		case 'deck':
			return f.preparing ? 'prep' : 'next';
		default:
			return f.justSang ? 'after' : f.out ? 'out' : 'rest';
	}
}

/** wide.md §4 "The Line agrees with the band": while your song is on stage (you're up, singing or retrying), the Line's
 *  head row is yours and repeats the band. /turn's 'failed' is on stage; 'failed-off' and 'cant' are not. */
export function stageHeadOf(screen: TurnScreen): 'up' | 'singing' | 'failed' | null {
	if (screen === 'up' || screen === 'partner') return 'up';
	return screen === 'singing' || screen === 'failed' ? screen : null;
}

/** The shapes with a head of their own ("You're next", "Couldn't play"); the others keep the song at the left. */
export const turnHead = (s: BandShape): boolean =>
	s === 'next' || s === 'prep' || s === 'up' || s === 'failed' || s === 'after';
