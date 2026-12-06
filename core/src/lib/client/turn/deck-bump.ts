// On deck never moves without a word (proposal 14), on the new screens: my turn was the next to play and another's
// now is, while someone else sings and I did not move the line. Pure; EncShell applies it to the party store.
import type { Now, Turn } from '$lib/contract';
import type { TurnId } from '$lib/party/types';
import { nextUpOf } from '$lib/party/derive';

type LineTurn = Pick<Turn, 'status' | 'mine' | 'singer' | 'partner' | 'songId'>;
export interface DeckRoom {
	lineOrder: readonly TurnId[];
	turns: ReadonlyMap<TurnId, LineTurn>;
	now: Pick<Now, 'turnId' | 'singer' | 'partner' | 'songId'> | null;
}

/**
 * One room update: my On deck turn now (to remember), and who goes first instead when I just lost it. On deck is the
 * screen's own (`nextUpOf`, G-23): a song still being made holds its place, so only a turn coming back ahead of mine
 * (a failed song picked again, a turn moved or added ahead) takes it. `selfMoved`: this phone moved the line a moment
 * ago (Not yet, a reorder), so it caused the change and is told nothing.
 */
export function deckBumpStep(
	was: TurnId | null,
	r: DeckRoom & { meId: string | null },
	selfMoved: boolean
): { deck: TurnId | null; bump: { singerId: string; youreNext: boolean } | null } {
	const id = nextUpOf(r.lineOrder, r.turns, r.now)?.turnId ?? null;
	const deck = id && r.turns.get(id)?.mine ? id : null;
	const nowMine = !!r.now && (r.now.singer.singerId === r.meId || r.now.partner?.singerId === r.meId);
	if (!was || deck === was || !id || deck || selfMoved || !r.now || nowMine || !r.lineOrder.includes(was))
		return { deck, bump: null };
	// Who follows is read with that turn on stage: whoever sings now is free again by then.
	const next = r.turns.get(id)!;
	const after = nextUpOf(
		r.lineOrder.filter((t) => t !== id),
		r.turns,
		{ turnId: id, ...next }
	)?.turnId;
	return { deck, bump: { singerId: r.turns.get(id)!.singer.singerId, youreNext: after === was } };
}
