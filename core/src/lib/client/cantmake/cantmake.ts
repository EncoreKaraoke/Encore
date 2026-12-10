// S-10 Can't make songs right now: the pure parts (whether the maker is off, which turns the page lists, whose they
// are), unit-tested once. The page reads the party store and hands these their inputs. See docs/FRONTEND.md.
import { t } from '$lib/copy';
import type { Turn } from '$lib/contract/state';

/** D-12, D-13: the box can't make songs while its warnings carry the maker one: the `make` check under the `maker`
 *  key (checks/build.ts), which the fixture door sends the same way. */
export const makerOff = (warnings: readonly { id: string; key: string }[] | undefined): boolean =>
	!!warnings?.some((w) => w.key === 'maker');

export interface CantMakeRow {
	turnId: string;
	songId: string;
	/** "Your song", or "Priya's song" ("Priya and Mina's song" for a duet). */
	owner: string;
}

/** §7: the held turns in line order while the maker is off; once it is back, every turn still being made, held or
 *  preparing, so one still held as the maker returns stays listed (#5323). */
export function cantMakeRows(p: {
	off: boolean;
	lineOrder: readonly string[];
	turns: ReadonlyMap<string, Pick<Turn, 'id' | 'status' | 'mine' | 'songId' | 'singer' | 'partner'>>;
	nameOf: (singerId: string) => string;
}): CantMakeRow[] {
	const want: readonly string[] = p.off ? ['held'] : ['held', 'preparing'];
	const s = t.state.cantMake;
	const rows: CantMakeRow[] = [];
	for (const id of p.lineOrder) {
		const turn = p.turns.get(id);
		if (!turn || !want.includes(turn.status)) continue;
		const names = [turn.singer, turn.partner].filter((x) => !!x).map((x) => p.nameOf(x.singerId));
		rows.push({ turnId: turn.id, songId: turn.songId, owner: turn.mine ? s.yours : s.theirs(names.join(' and ')) });
	}
	return rows;
}
