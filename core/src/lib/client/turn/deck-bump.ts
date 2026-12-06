// On deck never moves without a word (proposal 14), on the new screens: my turn was the next to play and another's
// now is, while someone else sings and I did not move the line. Pure; EncShell applies it to the party store.
import type { Now, Turn } from '$lib/contract';
import type { TurnId } from '$lib/party/types';

type LineTurn = Pick<Turn, 'status' | 'mine' | 'singer' | 'partner'>;
export interface DeckRoom {
	lineOrder: readonly TurnId[];
	turns: ReadonlyMap<TurnId, LineTurn>;
	now: Pick<Now, 'turnId' | 'singer' | 'partner'> | null;
}

/** The first turn after `from` that can start next: `queued` (its song is ready; `preparing` while it is made), and
 *  nobody in it on stage now. */
function nextPlayable(r: DeckRoom, from = 0): number {
	const onStage = new Set(r.now ? [r.now.singer.singerId, r.now.partner?.singerId] : []);
	for (let i = from; i < r.lineOrder.length; i++) {
		const id = r.lineOrder[i]!;
		const t = r.turns.get(id);
		if (!t || id === r.now?.turnId || t.status !== 'queued') continue;
		if (onStage.has(t.singer.singerId) || (t.partner && onStage.has(t.partner.singerId))) continue;
		return i;
	}
	return -1;
}

/**
 * One room update: my On deck turn now (to remember), and who goes first instead when I just lost it. `selfMoved`: this
 * phone moved the line a moment ago (Not yet, a reorder), so it caused the change and is told nothing.
 */
export function deckBumpStep(
	was: TurnId | null,
	r: DeckRoom & { meId: string | null },
	selfMoved: boolean
): { deck: TurnId | null; bump: { singerId: string; youreNext: boolean } | null } {
	const at = nextPlayable(r);
	const id = at < 0 ? null : r.lineOrder[at]!;
	const deck = id && r.turns.get(id)?.mine ? id : null;
	const nowMine = !!r.now && (r.now.singer.singerId === r.meId || r.now.partner?.singerId === r.meId);
	if (!was || deck === was || !id || deck || selfMoved || !r.now || nowMine || !r.lineOrder.includes(was))
		return { deck, bump: null };
	// "Then you" only when mine is the very next turn: the line's places count a turn still being made, so skipping it
	// here would say "then you" while my place is further back (#3148).
	return { deck, bump: { singerId: r.turns.get(id)!.singer.singerId, youreNext: r.lineOrder[at + 1] === was } };
}
