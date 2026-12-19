// Up for grabs (proposal 42): when nobody's queued, three songs this room sings that are already made, so a tap
// starts one with no wait. From the play log, which has no singer column, so nothing here can name anyone.
// See docs/SERVER.md#up-for-grabs.

import { isPlayable, isWaiting, readyToSing, songDisplay, type Media, type UpForGrabsSong } from '../../contract';
import type { PlayCount } from './play-log-repository';

/** Plays this far back rank a song. */
export const GRABS_WINDOW_MS = 180 * 86_400_000;
/** A box with fewer ready songs than this shows nothing: three picks from four would be the same every night. */
export const GRABS_MIN_READY = 5;
/** How many the TV shows: one row, readable from the sofa. */
export const GRABS_SHOWN = 3;

export interface UpForGrabsInputs {
	/** The runtime catalog; only songs ready to sing now, with words, are offered. */
	catalog: Iterable<Media>;
	/** Plays per song since `now - GRABS_WINDOW_MS`. */
	plays: PlayCount[];
	/** Songs to leave out: played tonight, queued now, or waiting out a delete. */
	taken: ReadonlySet<string>;
}

/** Ready, with words. A song with no lyrics is still singable, but not one to offer the room. */
export const offerable = (m: Media) => isPlayable(m) && readyToSing(m) && !!m.lyricsRef;

/** At most three songs, most played first, never two by one artist. Empty on a small or unplayed box. */
export function upForGrabs({ catalog, plays, taken }: UpForGrabsInputs): UpForGrabsSong[] {
	const ready = [...catalog].filter(offerable);
	const count = new Map(plays.map((p) => [p.mediaId, p.plays]));
	if (ready.length < GRABS_MIN_READY || !ready.some((m) => count.get(m.id))) return [];
	// Only songs this room has sung: no filler. Ties go to the newer song (ids are ULIDs, so they sort by time).
	const ranked = ready
		.filter((m) => count.get(m.id) && !taken.has(m.id))
		.sort((a, b) => count.get(b.id)! - count.get(a.id)! || (a.id < b.id ? 1 : -1));
	const artists = new Set<string>();
	const out: UpForGrabsSong[] = [];
	for (const m of ranked) {
		const { title, artist } = songDisplay(m);
		// An unknown artist is nobody's, so it never blocks another song.
		const key = artist?.trim().toLowerCase() || m.id;
		if (artists.has(key)) continue;
		artists.add(key);
		out.push({ mediaId: m.id, title, artist: artist ?? '' });
		if (out.length === GRABS_SHOWN) break;
	}
	return out;
}

/** A pick is reused this long while the queue stays empty. */
export const GRABS_REFRESH_MS = 60_000;

/** Nothing waiting, a song on or not: the lobby and the phone's empty Queue offer songs (#1535). The playing song is
 *  an entry, so `upForGrabsFor` never offers it. */
export function queueIdle(state: { entries: readonly { status: string }[] }): boolean {
	return !state.entries.some(isWaiting);
}

export interface GrabsSourceDeps {
	enabled: () => boolean;
	idle: () => boolean;
	pick: () => UpForGrabsSong[];
	/** Still offerable and not being deleted. A pick with a song that is not gets taken again at once. */
	stillOffered: (mediaId: string) => boolean;
	now: () => number;
}

/** What `queue:sync` carries: undefined (the field absent) while the switch is off, the queue is busy, or there is
 *  nothing to offer. `emptied` is the queue going empty, which always picks afresh. */
export function grabsSource(deps: GrabsSourceDeps): (emptied?: boolean) => UpForGrabsSong[] | undefined {
	let at = -Infinity;
	let songs: UpForGrabsSong[] = [];
	return (emptied = false) => {
		if (!deps.enabled() || !deps.idle()) return undefined;
		if (emptied || deps.now() - at >= GRABS_REFRESH_MS || !songs.every((s) => deps.stillOffered(s.mediaId))) {
			songs = deps.pick();
			at = deps.now();
		}
		const shown = songs.filter((s) => deps.stillOffered(s.mediaId));
		return shown.length ? shown : undefined;
	};
}
