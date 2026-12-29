// "Same song?" (proposal 33, PR 4): the library's likely duplicates, the host's merge, and "They're different".
// See docs/SERVER.md#same-song.

import { isWaiting, type Media, type QueueEntry, type QueueOp } from '../../contract';
import { SAME_SONG_SECONDS, songKey } from '../../../../../lists/src/text';
import { librarySong, type PendingDeletes } from './library-manage';

// The keys live with the lists service's matcher (#6104), so the library and outside lists compare alike.
export { songKey };

/** A parsed title, or the raw one after an uploader's "Artist - " prefix. */
export function titleOf(m: Media): string {
	if (m.titleCanonical) return m.titleCanonical;
	const dash = m.title.indexOf(' - ');
	return dash > 0 ? m.title.slice(dash + 3) : m.title;
}

export function artistOf(m: Media): string | null {
	if (m.artistCanonical) return m.artistCanonical;
	const dash = m.title.indexOf(' - ');
	return dash > 0 ? m.title.slice(0, dash) : null;
}

/** Pairs that look like one song twice: the same title, the same artist when both have one, and lengths within
 *  {@link SAME_SONG_SECONDS}. A pair the host called different is never offered again. */
export function likelyPairs(songs: readonly Media[], notSame: (id: string) => readonly string[]): [string, string][] {
	const byTitle = new Map<string, Media[]>();
	for (const m of songs) {
		const key = songKey(titleOf(m));
		if (!key) continue;
		byTitle.set(key, [...(byTitle.get(key) ?? []), m]);
	}
	const pairs: [string, string][] = [];
	for (const group of byTitle.values()) {
		for (let i = 0; i < group.length; i++) {
			for (let j = i + 1; j < group.length; j++) {
				const [a, b] = [group[i]!, group[j]!];
				const [x, y] = [artistOf(a), artistOf(b)];
				if (x && y && songKey(x) !== songKey(y)) continue;
				if (Math.abs(a.durationSec - b.durationSec) > SAME_SONG_SECONDS) continue;
				if (notSame(a.id).includes(b.id) || notSame(b.id).includes(a.id)) continue;
				pairs.push([a.id, b.id]);
			}
		}
	}
	return pairs;
}

export interface MergeDeps {
	mediaById: Map<string, Media>;
	pendingDeletes: Pick<PendingDeletes, 'has'>;
	state: { entries: readonly QueueEntry[]; applyQueueOp: (op: QueueOp) => unknown };
	/** Moves `drop`'s history and library facts (plays, Keep, added date, pairs) to `keep`. */
	moveHistory: (keep: Media, drop: Media) => void;
	publishQueue: () => void;
	/** The library delete, with no Undo window: the merge itself is the choice. */
	remove: (mediaId: string) => void;
}

/** One song from two. `drop`'s queued turns move to `keep` in their places; a `drop` playing now waits for its
 *  turn. The checks and every move run with no await between them, so a turn added meanwhile is always seen. */
export function mergeSongs(
	deps: MergeDeps,
	keepId: string,
	dropId: string
): { refused: 'unknown' | 'playing' } | { moved: number } {
	if (keepId === dropId) return { refused: 'unknown' };
	const keep = librarySong(deps, keepId);
	const drop = librarySong(deps, dropId);
	if (!keep || !drop) return { refused: 'unknown' };
	if (deps.state.entries.some((e) => e.mediaId === dropId && e.status === 'playing')) return { refused: 'playing' };

	const turns = deps.state.entries.filter((e) => e.mediaId === dropId && isWaiting(e));
	for (const e of turns) {
		deps.state.applyQueueOp({
			op: 'line.swap',
			id: e.id,
			mediaId: keepId,
			keyShift: e.keyShift ?? 0,
			guideLevel: e.guideLevel ?? null
		});
	}
	if (turns.length) deps.publishQueue();
	deps.moveHistory(keep, drop);
	deps.remove(dropId);
	return { moved: turns.length };
}
