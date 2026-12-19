// G-22 §7: your first turn waiting in the line, its place, and the turns before it. The place is its position in the
// full line; the ETA is the server's (D-25). Pure, so it is unit-tested.
import type { Turn } from '$lib/contract/state';
import { fullLineOf } from '$lib/client/drawer/line';

type Row = Pick<Turn, 'mine' | 'place' | 'etaMin' | 'out'>;

export interface Waiting {
	turnId: string;
	place: number;
	etaMin: number | null;
	/** The waiting turns before yours, each with its place. */
	before: { id: string; place: number }[];
}

/** A turn's place in the line: the server's, else (round 2 on, D-25 sends none) its index among the turns in line.
 *  Null when it isn't in the line. #5134: G-28's invite and its yes toast. */
export function lineSpotOf(
	lineOrder: readonly string[],
	turns: ReadonlyMap<string, Pick<Turn, 'place' | 'out'>>,
	id: string
): number | null {
	const place = turns.get(id)?.place;
	if (place != null) return place;
	const i = lineOrder.filter((x) => turns.has(x) && !turns.get(x)!.out).indexOf(id);
	return i < 0 ? null : i + 1;
}

export function waitingOf(lineOrder: readonly string[], turns: ReadonlyMap<string, Row>): Waiting | null {
	// G-22 §7 (#5675, DL-OWN-27): "you're Nth" is 1 + every turn ahead in the full line, later rounds included, so it is
	// your row's number in Everyone, and Before you lists each of them.
	const waiting = fullLineOf(lineOrder, turns);
	const i = waiting.findIndex((id) => turns.get(id)?.mine);
	if (i < 0) return null;
	return {
		turnId: waiting[i]!,
		place: i + 1,
		etaMin: turns.get(waiting[i]!)?.etaMin ?? null,
		before: waiting.slice(0, i).map((id, at) => ({ id, place: at + 1 }))
	};
}
