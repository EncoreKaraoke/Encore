// G-24 §7.4: the after-song memo. The `/turn` page keeps what it last saw of your song while it played, and when the
// stage moves off that turn the memo opens the after-song. Page memory only: a reload, Back or Forward never rebuilds
// it (a finished moment, AR-31). Pure, so each step is unit-tested.
import type { Cheers, MyPerformanceTonight, Turn } from '$lib/contract/state';

/** Your song as the page last saw it playing. */
export interface Sung {
	turnId: string;
	songId: string;
	title: string;
	people: number;
	/** The newest cheerers, newest first (at most 2). */
	names: string[];
}

export interface AfterSong extends Sung {
	/** You ended it yourself (End my song). */
	early: boolean;
}

/** One look at the stage: `sung` is what to keep, `after` the memo when your song just left it. */
export function watchSong(
	kept: Sung | null,
	seen: {
		singing: boolean;
		now: { turnId: string; songId: string } | null;
		title: string;
		cheers: Pick<Cheers, 'people' | 'cheering'>;
	},
	endedMine: string | null
): { sung: Sung | null; after: AfterSong | null } {
	const { now } = seen;
	if (seen.singing && now) {
		const names = seen.cheers.cheering.slice(0, 2);
		return {
			sung: { turnId: now.turnId, songId: now.songId, title: seen.title, people: seen.cheers.people, names },
			after: null
		};
	}
	// Still your turn (it failed, say): not an ending, and nothing to keep.
	if (!kept || now?.turnId === kept.turnId) return { sung: null, after: null };
	return { sung: null, after: { ...kept, early: endedMine === kept.turnId } };
}

/** What the screen says: the title and count from your own songs tonight (D-17, DL-BLD-39) once the server has it. */
export function afterView(
	memo: AfterSong,
	tonight: readonly MyPerformanceTonight[] = []
): { title: string; people: number; names: string[]; more: number } {
	const done = tonight.find((e) => e.songId === memo.songId);
	const people = done?.cheers ?? memo.people;
	const names = memo.names.slice(0, people);
	return { title: done?.song.title ?? memo.title, people, names, more: Math.max(0, people - names.length) };
}

/** Your next turn in the line and your place in it (the server's, else its index), or null. */
export function nextTurnOf(
	lineOrder: readonly string[],
	turns: ReadonlyMap<string, Pick<Turn, 'songId' | 'mine' | 'out' | 'place'>>
): { turnId: string; songId: string; place: number } | null {
	const i = lineOrder.findIndex((id) => turns.get(id)?.mine && !turns.get(id)?.out);
	if (i < 0) return null;
	const t = turns.get(lineOrder[i]!)!;
	return { turnId: lineOrder[i]!, songId: t.songId, place: t.place ?? i + 1 };
}
