import type { SongId } from '$lib/party/types';

/** For each shelf in page order, the song ids an earlier shelf already showed (C-SHELF-03): the server sends shelves
 *  un-deduped, and the page passes each set to its `Shelf` as `seen`. */
export function seenAbove(shelves: readonly { songs: readonly { id: SongId }[] }[]): Set<SongId>[] {
	const seen = new Set<SongId>();
	return shelves.map((s) => {
		const above = new Set(seen);
		for (const song of s.songs) seen.add(song.id);
		return above;
	});
}
