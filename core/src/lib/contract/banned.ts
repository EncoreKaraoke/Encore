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
	/** The admin let the built-in song through (#3583, `PUT /api/admin/banned-songs/builtin`); false by default. */
	builtinAllowed: boolean;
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

const FEAT = /(?:^|[\s([])(?:feat\.|ft\.|featuring\b).*$/;
const LIVE_TAIL = /\s*[([][^()[\]]*\blive\b[^()[\]]*[)\]]\s*$/;
const REMASTER_TAIL = /\s+-\s+[^-]*remaster[^-]*$/;

function plain(s: string): string {
	return s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

const words = (s: string): string =>
	s
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();

const titleWords = (title: string): string => {
	let t = plain(title);
	let prev: string;
	do {
		prev = t;
		t = t.replace(LIVE_TAIL, '').replace(REMASTER_TAIL, '');
	} while (t !== prev);
	return words(t.replace(FEAT, ''));
};

/** The one matcher (03 D-49): "title|artist", each side normalized, so a live take, a remaster or a featured credit is
 *  the same song, and another artist's song of the same name is not. Either side may come back empty. The server
 *  alone matches bans with it; the phone only asks `namesTitle`. */
export function banKey(title: string, artist: string): string {
	return `${titleWords(title)}|${words(plain(artist).replace(FEAT, ''))}`;
}

/** The query names the whole title, as whole words (#3583): "sweet caroline" or "neil diamond sweet caroline" does,
 *  "sweet" or "sweet carol" doesn't. Search's banned-song popup waits for this, so a partial query never opens it. */
export function namesTitle(q: string, title: string): boolean {
	const t = titleWords(title);
	return t !== '' && ` ${words(plain(q))} `.includes(` ${t} `);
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
