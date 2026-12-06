// "Tonight": the room's night, from what the room saw. See docs/SERVER.md#tonight.

import { NIGHT_GAP_MS } from './repository';

/** Tonight's plays: the run ending at the latest play with no 6-hour gap, and only if that play is within 6 hours. */
export function tonightPlays<P extends { at: number }>(plays: P[], now: number): P[] {
	if (plays.length === 0 || now - plays.at(-1)!.at >= NIGHT_GAP_MS) return [];
	let start = plays.length - 1;
	while (start > 0 && plays[start]!.at - plays[start - 1]!.at < NIGHT_GAP_MS) start--;
	return plays.slice(start);
}
