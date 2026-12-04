// "Your songs" under the empty Sing box: the wire shape, the row's sub-line, and a per-tab cache so coming back to Sing
// paints the list at once. See docs/FRONTEND.md#your-songs and docs/SERVER.md#playlists.

import { GUIDE_PRESETS, guidePresetOf } from '$lib/guide-preset';
import type { Media } from '$lib/contract';
import { legacyYourSongs } from '$lib/ws/legacy-adapter';

export interface YourSong {
	mediaId: string | null;
	title: string;
	artist: string | null;
	sung: number;
	lastSungAt: number | null;
	/** Null when you have not finished a turn of it. */
	keyShift: number | null;
	guideLevel: number | null;
	saved: { id: string; savedAt: number } | null;
	media: Media | null;
}

/** shim: legacy-adapter — each song's key and guide from its newest finished turn, which D-35's night shapes do not
 *  carry; the home page's server load (`(phone)/+page.server.ts`) supplies it. Deleted by the G-12..G-17 switch PR. */
export type YourSongPrefs = Record<string, { keyShift: number; guideLevel: number | null }>;
/** The dependency `YourSongs.svelte` invalidates before each refresh, so a song just sung brings its key. */
export const YOUR_SONG_PREFS = 'encore:your-song-prefs';

export interface YourSongs {
	songs: YourSong[];
	/** A guest who could tap Keep me: the list is on this phone only until they do. */
	canKeep: boolean;
}

/** `list` with `song`'s save removed: a song you have sung stays, unsaved; one you only saved goes. */
export function withoutSave(list: YourSongs, song: YourSong): YourSongs {
	return { ...list, songs: list.songs.flatMap((s) => (s !== song ? [s] : s.sung ? [{ ...s, saved: null }] : [])) };
}

const songKey = (s: YourSong) => s.mediaId ?? s.saved?.id;

/** `list` with one refused removal undone, and only that one (#1541): `song` gets its save back. If it left the list
 *  it goes back before the first song that followed it in `loaded` (the last list from the server, so no removal in
 *  flight is missing from it) and is still here, so refused removals come back in the list's own order (#1570).
 *  Another removal still in flight stays removed. */
export function withSaveBack(list: YourSongs, song: YourSong, loaded: YourSongs): YourSongs {
	if (!song.saved || list.songs.some((s) => s.saved?.id === song.saved!.id)) return list;
	const songs = [...list.songs];
	const i = song.mediaId === null ? -1 : songs.findIndex((s) => s.mediaId === song.mediaId);
	if (i >= 0) {
		songs[i] = { ...songs[i]!, saved: song.saved };
		return { ...list, songs };
	}
	const key = songKey(song);
	const after = loaded.songs.slice(loaded.songs.findIndex((s) => songKey(s) === key) + 1).map(songKey);
	const next = songs.findIndex((s) => after.includes(songKey(s)));
	songs.splice(next < 0 ? songs.length : next, 0, song);
	return { ...list, songs };
}

/** One of a Your songs row's chips: what it shows, and its words for a screen reader. */
export interface YourSongBadge {
	text: string;
	label: string;
	icon?: 'mic' | 'heart';
}

/** The row's chips (#1468): "−2", a mic with "Low", "×3". Only what is not zero. */
export function yourSongBadges(s: Pick<YourSong, 'keyShift' | 'guideLevel' | 'sung' | 'saved'>): YourSongBadge[] {
	const out: YourSongBadge[] = [];
	const shift = s.keyShift ?? 0;
	const n = Math.abs(shift);
	if (shift)
		out.push({
			text: `${shift < 0 ? '−' : '+'}${n}`,
			label: `${n} ${n === 1 ? 'key' : 'keys'} ${shift < 0 ? 'down' : 'up'}`
		});
	const preset = guidePresetOf(s.guideLevel);
	if (s.guideLevel && preset !== 'off') {
		const word = GUIDE_PRESETS.find((p) => p.id === preset)?.label ?? 'On';
		out.push({ text: word, label: `guide ${word.toLowerCase()}`, icon: 'mic' });
	}
	// Saved is the row's own heart key (proposal 36, PR 3), so no chip says it again.
	if (s.sung > 1) out.push({ text: `×${s.sung}`, label: `sung ${s.sung} times` });
	return out;
}

// Keyed by singer, like sing-search-keep: a shared phone never shows one guest's songs to the next.
let cached: { singer: string; songs: YourSongs } | null = null;
// The singer the latest load was for, so an answer that lands after a Leave or another load is not kept.
let asking: string | null = null;

/** The last answer this tab saw for this singer, for an instant repaint; `load` refreshes it. */
export const cachedYourSongs = (singer: string | undefined): YourSongs | null =>
	singer && cached?.singer === singer ? cached.songs : null;

/** No one is joined: keep nothing. */
export function forgetYourSongs(): void {
	cached = null;
	asking = null;
}

/** Null with no singer, or when the request failed: the box then stays as it is with no list. */
export async function loadYourSongs(singer: string | undefined, prefs: YourSongPrefs = {}): Promise<YourSongs | null> {
	if (!singer) return null;
	asking = singer;
	try {
		const sung = await legacyYourSongs(prefs); // shim: legacy-adapter (DL-BLD-53)
		if (!sung) return null;
		// shim: legacy-adapter — the Keep songs chip spoke for saves, which are hidden (DL-BLD-53).
		const songs: YourSongs = { songs: sung, canKeep: false };
		if (asking === singer) cached = { singer, songs };
		return songs;
	} catch {
		return null;
	}
}
