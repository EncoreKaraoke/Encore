// 03 D-49: banned songs. Sweet Caroline is built in and never stored; the admin keeps the rest and the headline pool on
// A-26. The server alone matches (`banKey`, server/banned.ts). See docs/SERVER.md#banned-songs.

export interface BannedSong {
	/** Normalized "title|artist": the identity, and the `{key}` of `DELETE /api/admin/banned-songs/{key}`. */
	key: string;
	/** As the admin saw them when banning, for display only. */
	title: string;
	artist: string;
	/** True only for `BUILTIN_BAN`. */
	builtin: boolean;
	/** ISO; null for the built-in row. */
	addedAt: string | null;
}

export interface BannedSongsAdmin {
	/** Always present, always first, never removable. */
	builtin: BannedSong;
	/** The admin's own bans, newest first; [] drives A-26's empty state. */
	songs: BannedSong[];
	/** The headline pool (custom bans only). */
	phrases: string[];
}

/** Which card a refused phone shows: the built-in one has its own headline, a custom one draws from the pool. */
export type BanShame = 'builtin' | 'custom';

/** The old wire's refusal, `${SONG_BANNED_REFUSAL}: builtin|custom` (`op:reject.reason`); the D-01 `reject` says
 *  `song_banned` with `detail.shame`. */
export const SONG_BANNED_REFUSAL = 'that song is banned';

/** The ban's `detail.shame` in an old-wire refusal, or null for any other refusal. */
export function bannedShameOf(reason: string): BanShame | null {
	if (!reason.startsWith(`${SONG_BANNED_REFUSAL}: `)) return null;
	const shame = reason.slice(SONG_BANNED_REFUSAL.length + 2);
	return shame === 'builtin' || shame === 'custom' ? shame : null;
}

export const BUILTIN_BAN = {
	title: 'Sweet Caroline',
	artist: 'Neil Diamond',
	key: 'sweet caroline|neil diamond'
} as const;
/** Characters per headline, after trim. */
export const SHAME_PHRASE_MAX = 60;
/** Headlines in the pool. */
export const SHAME_PHRASES_MAX = 50;
/** The admin's bans; the built-in one is not counted. */
export const BANNED_SONGS_MAX = 200;
export const DEFAULT_SHAME_PHRASES = [
	'Are you sure about this?',
	'We need to talk.',
	'Bold choice. Too bold.',
	'Your friends asked us to stop you.',
	"This one's been sung enough for one lifetime.",
	"Put the phone down and think about what you've done.",
	"The room voted. It's a no.",
	'Not tonight. Maybe not ever.'
] as const;
