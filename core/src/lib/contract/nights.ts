// 03 D-35's personal history on the wire: Your nights (G-33), a past night and Tonight (G-34), and the three exits'
// bodies (G-37, G-29). Types and the inbound guards only. See docs/SERVER.md#your-night.
import type { PersonRef } from './roles';
import type { RecapSong, RecapTotals, Song } from './state';
import { MAX_KEY_SHIFT } from './core/types';
import { clampGuideLevel } from './lyrics/guide-level';

/** Every saved night counts cheers in *people* (D-06). The field stays on the wire so a reader never has to assume
 *  the unit; it has one value, because no night predates the fresh baseline (03 §3). */
export type CheersUnit = 'people';

/** `id = 'tonight'` is reserved for `GET /api/me/nights/tonight`: no stored night ever takes it. */
export const TONIGHT_NIGHT_ID = 'tonight';

export interface NightSummary {
	id: string;
	/** "Sat 14 Nov", formatted by the server in the phone's zone (`encore_tz`), never re-formatted on the phone. */
	date: string;
	/** The room's name as it was that night. */
	place: string;
	/** This person's sung songs that night. */
	songCount: number;
	cheers: number;
	cheersUnit: CheersUnit;
	/** The caller's own song with the most cheers that night. */
	bestSongId: string;
	/** Inlined: G-33's row shows its art without a second fetch. */
	bestSong: Song;
}

/** `GET /api/me/nights`: ended nights only, newest first. `count` is G-29's "Your nights" (= `nights.length`). */
export interface MeNights {
	keep: boolean;
	count: number;
	nights: NightSummary[];
}

export interface NightRecap {
	id: string;
	date: string;
	/** The night's day as `yyyy-mm-dd` in the phone's zone: G-34's picture is `encore-night-{day}.png` (DL-BLD-193). */
	day?: string;
	place: string;
	/** The caller's own, in the order they were sung. */
	songs: Song[];
	cheers: number;
	cheersUnit: CheersUnit;
	bestSongId: string;
	/** A duet partner that night (the first one, matching the prototype's single card), with their first name when
	 *  the box still knows them: they are seldom in tonight's room. */
	with?: PersonRef & { firstName?: string };
	/** The room's most-sung title that night, as a plain string. */
	top: string;
	/** How many people sang that night. */
	singers: number;
}

/** `song` inline (D-17, DL-BLD-39). */
export interface MyPerformance {
	songId: string;
	song: RecapSong;
	cheers: number;
	partner?: PersonRef;
}

export interface TonightRecap {
	/** D-17 `recapOf()`'s own output for this room, unchanged. */
	room: RecapTotals;
	/** The caller's performances tonight, in the order they were sung. */
	mine: MyPerformance[];
}

/** `PUT /api/me/nights/keep`. */
export interface KeepNightsRequest {
	keep: boolean;
}

/** `DELETE /api/me/history`: how many of the caller's nights went. */
export interface DeletedHistory {
	deleted: number;
}

/** API-02: `{ keep: boolean }` and nothing else. */
export function isKeepNightsRequest(body: unknown): body is KeepNightsRequest {
	if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
	const keys = Object.keys(body);
	return keys.length === 1 && keys[0] === 'keep' && typeof (body as KeepNightsRequest).keep === 'boolean';
}

/** NEW-05: the key a song is added at, and its guide (null: the room's default). */
export interface SongPrefs {
	keyShift: number;
	guideLevel: number | null;
}

/** `GET /api/me/songs`: every song sung in an ended night, the latest first, how often, and what an add of it would
 *  use. */
export interface MeSongs {
	songs: (SongPrefs & { song: Song; lastSungAt: number; timesSung: number })[];
}

/** `GET /api/me/stats` (NEW-06): songs sung, nights and cheers got, over the same ended nights as Your nights. */
export interface MeStats {
	songs: number;
	nights: number;
	cheers: number;
}

/** `PUT /api/me/songs/{mediaId}/prefs`: exactly the two fields, each in the range an add accepts. */
export function isSongPrefs(body: unknown): body is SongPrefs {
	if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
	const { keyShift, guideLevel, ...rest } = body as Record<string, unknown>;
	return (
		!Object.keys(rest).length &&
		Number.isInteger(keyShift) &&
		Math.abs(keyShift as number) <= MAX_KEY_SHIFT &&
		(guideLevel === null || (typeof guideLevel === 'number' && clampGuideLevel(guideLevel) === guideLevel))
	);
}

/** API-02 for the three exits' `{}`: no body at all, or an empty object. */
export function isEmptyRequest(body: unknown): boolean {
	return (
		body === undefined || (!!body && typeof body === 'object' && !Array.isArray(body) && !Object.keys(body).length)
	);
}
