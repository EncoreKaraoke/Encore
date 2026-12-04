// The TV's `songs` (D-21 gap, ENC-TVC-613): every song the stage, next up and the line name, once each, in that order.
// Shared, so the server's snapshot and the TV's applied deltas order them the same way.
import type { Song, TvSnapshot } from './state';

type Named = Pick<TvSnapshot, 'now' | 'nextUp' | 'line'>;

/** The song ids `now`, `nextUp` and `line.turns` name, first mention first. */
export function tvSongIds(s: Named): string[] {
	const ids = [s.now?.songId, s.nextUp?.songId, ...s.line.turns.map((t) => t.songId)];
	return [...new Set(ids.filter((id): id is string => !!id))];
}

/** Those songs from `pool`, in `tvSongIds` order; an id the pool lacks is left out. */
export function tvSongsOf(s: Named, pool: Iterable<Song>): Song[] {
	const byId = new Map([...pool].map((song) => [song.id, song]));
	return tvSongIds(s).flatMap((id) => byId.get(id) ?? []);
}
