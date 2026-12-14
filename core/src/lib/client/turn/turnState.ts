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
	| 'cant' // G-25's plate in G-23's place: your next song can't be made (D-11) or waits for a maker (D-12)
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

/** A duet's other singer as this phone sees it (G-23, G-24 §3.1 row 4, G-25 §4): the partner on the lead's phone, the
 *  lead on the partner's (#4971). Null for a solo turn. */
export function otherSinger<P extends { id: string }>(singer: P | null, partner: P | null, me?: string): P | null {
	if (!singer || !partner) return null;
	return singer.id === me ? partner : singer;
}

/** G-24 §3.1 row 5's guide word for `Now.guideLevel` (0 to 1, null when the song has none): off, low or full. */
export const guideName = (level: number | null): 'off' | 'low' | 'full' =>
	!level ? 'off' : level < 1 ? 'low' : 'full';

/** The turn at the front of the line (past the stage and any `picking` turn), when it is yours and its song can't be
 *  made (`failed`) or waits for a maker (`held`): where On deck said "Still getting your song ready". */
export function cantTurnOf(i: Pick<TurnInput, 'now' | 'turns' | 'lineOrder'>): string | null {
	const front = i.lineOrder.find((id) => id !== i.now?.turnId && i.turns.get(id)?.status !== 'picking');
	const t = front ? i.turns.get(front) : undefined;
	return front && t?.mine && (t.status === 'failed' || t.status === 'held') ? front : null;
}

/** G-24's lead-in row (DL-OWN-22): whole seconds to the song's first sung line, `ceil(firstLineSec − position)` on the
 *  song clock (`serverNow`, epoch ms on core's clock), while the song plays and is more than 2 s from it (the TV's T-04
 *  hand-over, as the server's `LEAD_IN_HANDOVER_SEC`); else null. */
export function leadInLeft(
	now: Pick<Now, 'state' | 'firstLineSec' | 'positionSec' | 'positionAt'> | null,
	serverNow: number
): number | null {
	if (now?.state !== 'playing' || now.firstLineSec == null) return null;
	const left = now.firstLineSec - (now.positionSec + (serverNow - Date.parse(now.positionAt)) / 1000);
	return left > 2 ? Math.ceil(left) : null;
}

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
	if (cantTurnOf(i)) return 'cant';
	if (i.nextUp && i.turns.get(i.nextUp.turnId)?.mine) return 'deck';
	if (i.myTurns.length) return 'waiting';
	return 'none';
}

/** G-23 (DL-BLD-205): the turn On deck shows, the drawer's subpage, when `/turn` would resolve to it; else null. */
export const deckTurnOf = (i: Omit<TurnInput, 'afterSong'>): string | null =>
	resolveTurnScreen({ ...i, afterSong: false }) === 'deck' ? (i.nextUp?.turnId ?? null) : null;
