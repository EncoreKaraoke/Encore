// A song's cover on the wire (#5484): the box serves it, so the phone never reaches the image host. One rule for every
// list a phone draws song cards from: Search, song detail and Discover's shelves (#5490 carried it on Search only).
import type { Media, Song } from '../../contract';
import { isCoverUrl, thumbKey } from '../media/thumbs';

/** The stored cover URL the box will fetch for `m`; undefined for none, or a host it won't fetch from. */
export const coverUrlOf = (m: Media): string | undefined =>
	m.thumbnail && isCoverUrl(m.thumbnail) ? m.thumbnail : undefined;

/** `song` with `art`, the box's own cover path for `m`, when it has a cover. `v` changes with the cover. */
export function withArt<S extends Song>(m: Media, song: S): S {
	const cover = coverUrlOf(m);
	if (!cover) return song;
	return { ...song, art: `/api/songs/${encodeURIComponent(m.id)}/cover?v=${thumbKey(cover).slice(0, 12)}` };
}
