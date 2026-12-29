// The matcher's strict test (#6103): whether a catalogue's song is an outside list's track, and the key a lookup is
// kept under. No similarity score: the same title, artist and length, by the spellings `aliases.ts` allows. Core's
// `lists/matcher.ts` runs the lookups and the library check with it. See docs/arch/06-lists.md#5-one-matcher-whatever-the-provider.
import { createHash } from 'node:crypto';
import { sameBilling, takesOf, titleKeys } from './aliases';
import { SAME_SONG_SECONDS, foldLatin, songKey } from './text';
import type { ExternalTrack } from './types';

/** What a catalogue says of a song: a search hit's names and length. */
interface Hit {
	title: string;
	artist?: string | null;
	durationSec?: number;
}

/** The track as the cache knows it: a SHA-256 of its artist, title and length bucket, so two lists' copies of a song
 *  share one and nothing on disk is a copy of a provider's list (Deezer's terms allow no local copy). */
export const trackKey = (t: ExternalTrack): string =>
	createHash('sha256')
		.update(
			[songKey(t.artist), songKey(t.title), t.durationSec ? Math.round(t.durationSec / SAME_SONG_SECONDS) : ''].join(
				'\u0000'
			)
		)
		.digest('hex');

/** The same credit; one that goes on after a space ("Lionel Hampton Orchestra", "Harris Jayaraj - Topic"); or the same
 *  billing (`aliases.ts`). Never a piece of a band's own name ("AC" in "AC/DC", "Fire" in "Earth, Wind & Fire").
 *  shortcut: a band whose first word is another artist's whole name ("Earth" and "Earth, Wind & Fire") still
 *  matches through the billing; the title and length must match too. */
function sameArtist(a: string, b: string): boolean {
	const [x, y] = [songKey(a), songKey(b)];
	// Latin accents folded as songKey folds them, punctuation kept, so "AC/DC" still never starts with "AC ".
	const [p, q] = [a, b].map((s) => foldLatin(s).toLowerCase().trim());
	return !!x && !!y && (x === y || p!.startsWith(`${q} `) || q!.startsWith(`${p} `) || sameBilling(a, b));
}

/** One spelling of the title in common (`titleKeys`), never a near one, naming the same takes (`takesOf`). */
function sameTitle(a: string, b: string): boolean {
	const theirs = titleKeys(b);
	return takesOf(a) === takesOf(b) && [...titleKeys(a)].some((k) => theirs.has(k));
}

/** Same title, same artist, and lengths within SAME_SONG_SECONDS when both are known. */
export function same(
	title: string,
	artist: string | null | undefined,
	sec: number | undefined,
	t: ExternalTrack
): boolean {
	if (!sameTitle(title, t.title)) return false;
	if (!artist || !sameArtist(artist, t.artist)) return false;
	return !sec || !t.durationSec || Math.abs(sec - t.durationSec) <= SAME_SONG_SECONDS;
}

/** Whether YouTube Music's top hit is this track. Its song search never comes back empty, so this is the guard. */
export const hitMatches = (hit: Hit, t: ExternalTrack): boolean => same(hit.title, hit.artist, hit.durationSec, t);
