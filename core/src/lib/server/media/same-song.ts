// "Same song?" (proposal 33, PR 4): the library's likely duplicates, the host's merge, and "They're different".
// See docs/SERVER.md#same-song.

import { and, eq, sql } from 'drizzle-orm';
import type { DB } from '../db/index';
import { crateItems, performances, playlistItems, plays } from '../db/schema';
import { isWaiting, type Media, type QueueEntry, type QueueOp } from '../../contract';
import { librarySong, type PendingDeletes } from './library-manage';
import { readSidecarInOrder, updateSidecar, type MediaSidecar } from './sidecar';

/** A lead-in or a fade apart is one song; a live take or an extended mix is not. */
export const SAME_SONG_SECONDS = 5;

const NOISE = /\b(official|music|lyrics?|video|audio|karaoke|instrumental|hd|4k|mv|remaster(ed)?|version)\b/g;

/** A title or artist reduced to what two uploads of one song share: no case, accents, brackets, "feat." or video
 *  words. Letters of every script stay, so 東京 and Tokyo never match each other. */
export function songKey(s: string): string {
	return s
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[([{【「].*?[)\]}】」]/g, ' ')
		.replace(/\s(feat|ft)\.?\s.*$/, ' ')
		.replace(NOISE, ' ')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

/** A parsed title, or the raw one after an uploader's "Artist - " prefix. */
function titleOf(m: Media): string {
	if (m.titleCanonical) return m.titleCanonical;
	const dash = m.title.indexOf(' - ');
	return dash > 0 ? m.title.slice(dash + 3) : m.title;
}

function artistOf(m: Media): string | null {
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

/** "They're different", on both songs, so either one's record alone keeps the pair apart. */
export async function markDifferent(a: string, b: string): Promise<boolean> {
	const note = (id: string, other: string) =>
		updateSidecar(id, (s) => {
			if (!s) return null;
			s.library.notSame = [...new Set([...(s.library.notSame ?? []), other])];
			return s;
		});
	const [x, y] = await Promise.all([note(a, b), note(b, a)]);
	return x !== null && y !== null;
}

/** The kept song takes the other's plays, Keep and the earlier added date. */
export function mergeLibrary(keep: MediaSidecar, drop: MediaSidecar | null): MediaSidecar {
	if (!drop) return keep;
	const lib = keep.library;
	lib.playCount += drop.library.playCount;
	lib.addedAt = Math.min(lib.addedAt, drop.library.addedAt);
	const last = Math.max(lib.lastPlayedAt ?? 0, drop.library.lastPlayedAt ?? 0);
	lib.lastPlayedAt = last || null;
	if (drop.library.keep) lib.keep = true;
	const notSame = [...new Set([...(lib.notSame ?? []), ...(drop.library.notSame ?? [])])].filter(
		(id) => id !== keep.id && id !== drop.id
	);
	if (notSame.length) lib.notSame = notSame;
	else delete lib.notSame;
	return keep;
}

/** Plays, recaps, crate items and playlist items of `drop` become `keep`'s, in one transaction. A crate or playlist
 *  holding both keeps one item. */
export function moveHistory(db: DB, keep: Media, drop: Media): void {
	db.transaction((tx) => {
		tx.update(plays).set({ mediaId: keep.id }).where(eq(plays.mediaId, drop.id)).run();
		// Crate items name the song by id, so they move whatever the origins (#3824).
		tx.run(sql`UPDATE OR IGNORE ${crateItems} SET media_id = ${keep.id} WHERE media_id = ${drop.id}`);
		tx.delete(crateItems).where(eq(crateItems.mediaId, drop.id)).run();
		tx.update(performances).set({ mediaId: keep.id }).where(eq(performances.mediaId, drop.id)).run();
		// One origin: the items are already the kept song's, and the delete below would take them.
		if (keep.source === drop.source && keep.sourceRef === drop.sourceRef) return;
		tx.run(
			sql`UPDATE OR IGNORE ${playlistItems} SET media_ref_source = ${keep.source}, media_ref = ${keep.sourceRef},
				title = ${keep.title}, artist = ${keep.artist ?? null}
				WHERE media_ref_source = ${drop.source} AND media_ref = ${drop.sourceRef}`
		);
		tx.delete(playlistItems)
			.where(and(eq(playlistItems.mediaRefSource, drop.source), eq(playlistItems.mediaRef, drop.sourceRef)))
			.run();
	});
}

export interface MergeDeps {
	mediaById: Map<string, Media>;
	pendingDeletes: Pick<PendingDeletes, 'has'>;
	state: { entries: readonly QueueEntry[]; applyQueueOp: (op: QueueOp) => unknown };
	moveHistory: (keep: Media, drop: Media) => void;
	publishQueue: () => void;
	/** The library delete, with no Undo window: the merge itself is the choice. */
	remove: (mediaId: string) => void;
}

/** One song from two. `drop`'s queued turns move to `keep` in their places; a `drop` playing now waits for its
 *  turn. The checks and every move run with no await between them, so a turn added meanwhile is always seen. */
export async function mergeSongs(
	deps: MergeDeps,
	keepId: string,
	dropId: string
): Promise<{ refused: 'unknown' | 'playing' } | { moved: number }> {
	if (keepId === dropId || !librarySong(deps, keepId) || !librarySong(deps, dropId)) return { refused: 'unknown' };
	const dropSide = await readSidecarInOrder(dropId);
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
	await updateSidecar(keepId, (s) => (s ? mergeLibrary(s, dropSide) : null));
	return { moved: turns.length };
}
