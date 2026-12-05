// G-24 §1.2: which `/turn` screen shows. One route for G-22 to G-28; the screen is state, never the URL (01 §6.3).
// Pure, so every row is unit-tested (QA-15); the page re-reads it on each coalesced store change.
import type { Now, Person, Turn } from '$lib/contract/state';

export type TurnScreen =
	| 'failed' // G-25, on stage
	| 'partner' // You're up, your duet partner isn't ready
	| 'up' // You're up
	| 'singing'
	| 'after' // after-song (the page's memo)
	| 'failed-off' // G-25, yielded, still first
	| 'deck' // G-23 On deck
	| 'waiting' // G-22
	| 'none'; // no turn: home on load, G-22's out-of-line state in place

export interface TurnInput {
	me: string | undefined;
	now: Pick<Now, 'turnId' | 'singer' | 'partner' | 'state'> | null;
	turns: ReadonlyMap<string, Pick<Turn, 'status' | 'mine'>>;
	lineOrder: readonly string[];
	people: ReadonlyMap<string, Pick<Person, 'here' | 'away'>>;
	nextUp: { turnId: string } | null;
	myTurns: readonly string[];
	/** §7.4: this page saw your song end, and the after-song isn't dismissed. */
	afterSong: boolean;
}

/** The song on stage is yours: you sing it, or you're its joined partner (D-37). */
export const onStageIsMine = (i: Pick<TurnInput, 'me' | 'now'>): boolean =>
	!!i.me && !!i.now && (i.now.singer.singerId === i.me || i.now.partner?.singerId === i.me);

/** The other singer of a duet on stage isn't ready: away, or not here (§1.2 row 2). */
function partnerMissing(i: TurnInput): boolean {
	const other = i.now?.singer.singerId === i.me ? i.now?.partner : i.now?.singer;
	if (!other) return false;
	const p = i.people.get(other.singerId);
	return !p || p.away || !p.here;
}

/** G-24 §3.1 row 5's guide word for `Now.guideLevel` (0 to 1, null when the song has none): off, low or full. */
export const guideName = (level: number | null): 'off' | 'low' | 'full' =>
	!level ? 'off' : level < 1 ? 'low' : 'full';

export function resolveTurnScreen(i: TurnInput): TurnScreen {
	if (onStageIsMine(i) && i.now) {
		if (i.now.state === 'failed' || i.turns.get(i.now.turnId)?.status === 'picking') return 'failed';
		if (i.now.state === 'intro') return i.now.partner && partnerMissing(i) ? 'partner' : 'up';
		return 'singing';
	}
	// Before the after-song: a song that failed mid-song also left the stage while this page watched, and it is held
	// for a new pick (G-25), not sung.
	if (i.lineOrder.some((id) => i.turns.get(id)?.mine && i.turns.get(id)?.status === 'picking')) return 'failed-off';
	if (i.afterSong) return 'after';
	if (i.nextUp && i.turns.get(i.nextUp.turnId)?.mine) return 'deck';
	if (i.myTurns.length) return 'waiting';
	return 'none';
}
