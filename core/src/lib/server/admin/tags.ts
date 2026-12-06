// A-22 Tag songs (a P2 stub, admin.js vTags): the ready songs that carry tags, each with its moods, genres and tags,
// read only. Adding tags by hand is the later extension.
import type { Media } from '../../contract';

export interface TaggedSong {
	id: string;
	title: string;
	artist: string | null;
	tags: string[];
}

/** How many songs the page lists; the rest are counted. */
export const TAGS_SHOWN = 50;
const ORDER = { mood: 0, genre: 1, tag: 2 } as const;

/** The tagged ready songs by title, moods first, then genres, then tags; songs with none are left out. */
export function taggedSongs(
	ready: Media[],
	rows: { mediaId: string; kind: keyof typeof ORDER; value: string }[],
	shown = TAGS_SHOWN
): { songs: TaggedSong[]; more: number } {
	const byMedia = new Map<string, typeof rows>();
	for (const r of rows) byMedia.set(r.mediaId, [...(byMedia.get(r.mediaId) ?? []), r]);
	const songs = ready
		.filter((m) => byMedia.has(m.id))
		.map((m) => ({
			id: m.id,
			title: m.titleCanonical ?? m.title,
			artist: m.artistCanonical ?? m.artist ?? null,
			tags: [
				...new Set(
					byMedia
						.get(m.id)!
						.toSorted((a, b) => ORDER[a.kind] - ORDER[b.kind])
						.map((r) => r.value)
				)
			]
		}))
		.sort((a, b) => a.title.localeCompare(b.title));
	return { songs: songs.slice(0, shown), more: Math.max(0, songs.length - shown) };
}
