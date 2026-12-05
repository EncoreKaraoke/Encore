// G-22 §7: your first turn waiting in the line, its place, and the turns before it. The place and ETA are the
// server's (D-25); the index stands in for a place not sent yet. Pure, so it is unit-tested.
import type { Turn } from '$lib/contract/state';
import { everyoneIdsOf } from '$lib/client/drawer/line';

type Row = Pick<Turn, 'mine' | 'place' | 'etaMin' | 'out'>;

export interface Waiting {
	turnId: string;
	place: number;
	etaMin: number | null;
	/** The waiting turns before yours, each with its place. */
	before: { id: string; place: number }[];
}

export function waitingOf(lineOrder: readonly string[], turns: ReadonlyMap<string, Row>): Waiting | null {
	const waiting = everyoneIdsOf(lineOrder, turns);
	const i = waiting.findIndex((id) => turns.get(id)?.mine);
	if (i < 0) return null;
	const placeOf = (id: string, at: number) => turns.get(id)?.place ?? at + 1;
	return {
		turnId: waiting[i]!,
		place: placeOf(waiting[i]!, i),
		etaMin: turns.get(waiting[i]!)?.etaMin ?? null,
		before: waiting.slice(0, i).map((id, at) => ({ id, place: placeOf(id, at) }))
	};
}
