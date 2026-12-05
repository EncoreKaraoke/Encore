// C-13 Crate editor (D-09, D-42): a crate's rows as C6 shows them and how many of its songs are ready. Pure, so
// unit-tested; the item ops' optimistic order is the playlist's `applyOp`. See docs/FRONTEND.md#c-13-crate-editor.
import type { Crate, CrateItem, Song } from '$lib/contract';
import type { ListItemView } from '$lib/party/types';
import { songViewOf } from '$lib/client/discover/discover';
import { tagOf } from '$lib/client/playlists/playlist';

export interface CrateRow {
	item: CrateItem;
	view: ListItemView;
}

/** One row per item that still has its song, numbered in order, with ≤ 1 tag: can't, prep or on hold (C2). */
export function rowsOf(items: readonly CrateItem[], songs: readonly Song[]): CrateRow[] {
	const byId = new Map(songs.map((s) => [s.id, s]));
	return items
		.flatMap((item) => {
			const song = byId.get(item.songId);
			return song ? [{ item, song }] : [];
		})
		.map(({ item, song }, i) => {
			const base = songViewOf(song, i);
			const tag = tagOf(song.state, false);
			return { item, view: { id: item.id, place: i + 1, song: { ...base, tags: tag ? [tag] : [] } } };
		});
}

/** D-09's `readyCount`: items whose song isn't `cant` (prep and held count), recomputed after a local op. */
export function readyOf(items: readonly CrateItem[], songs: readonly Song[]): number {
	const byId = new Map(songs.map((s) => [s.id, s]));
	return items.filter((i) => {
		const s = byId.get(i.songId);
		return !!s && s.state !== 'cant';
	}).length;
}

/** Fewer than three ready: the warn plate shows and Feature it waits (C-13 §3, §5). */
export const fewReady = (c: Pick<Crate, 'readyCount'>): boolean => c.readyCount < 3;

/** A name to save: trimmed, 1–24 characters; anything else keeps the old name and sends nothing (C-13 §6). */
export function nameToSave(typed: string, current: string): string | null {
	const n = typed.trim();
	return n && n.length <= 24 && n !== current ? n : null;
}
