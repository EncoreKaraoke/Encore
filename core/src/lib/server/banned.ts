// D-49: banned songs on the server. `banKey` is the only matcher; `BanList` holds the box's bans (the built-in one is a
// constant, never stored) and the headline pool, on the `global_settings` row. See docs/SERVER.md#banned-songs.
// shortcut: the ban set is matched in memory per request; move to an indexed table only if a box ever needs more than
// BANNED_SONGS_MAX bans.
import {
	BANNED_SONGS_MAX,
	BUILTIN_BAN,
	DEFAULT_SHAME_PHRASES,
	SHAME_PHRASE_MAX,
	SHAME_PHRASES_MAX,
	type BannedSong,
	type BannedSongsAdmin,
	type BanShame,
	type Media,
	banKey,
	foldText
} from '../contract';
import type { SettingsRepository } from './state/settings-repository';

/** The key names a title. The artist side may be empty: a library song with no artist is banned as just that, and
 *  the exact-key match keeps it to songs of that title with no artist. Requiring both sides left such a song's Ban
 *  answering "Couldn't save". */
const hasTitle = (key: string): boolean => /^[^|]+\|[^|]*$/.test(key);

const BUILTIN: BannedSong = { ...BUILTIN_BAN, builtin: true, addedAt: null };

export type BanWrite<T> =
	| { ok: true; value: T }
	| { ok: false; code: 'bad_request' | 'duplicate' | 'forbidden' | 'not_found'; detail?: Record<string, string> };

export class BanList {
	#songs: BannedSong[] | null = null;
	#builtinAllowed: boolean | null = null;
	#rev = 0;
	#warned = false;

	constructor(
		private readonly settings: Pick<
			SettingsRepository,
			'getBanColumns' | 'setBanColumn' | 'getBuiltinBanAllowed' | 'setBuiltinBanAllowed'
		>,
		private readonly warn: (line: string) => void = (l) => console.warn(`[core] ${l}`)
	) {}

	/** Bumped on every write (ApiOk `rev`); nothing is broadcast to rooms. */
	get rev(): number {
		return this.#rev;
	}

	/** The admin's bans, newest first. Bad JSON reads as [] and is logged once; the built-in ban never depends on it. */
	songs(): BannedSong[] {
		if (this.#songs) return this.#songs;
		const raw = this.settings.getBanColumns().bannedSongs;
		let list: BannedSong[] = [];
		if (raw !== null) {
			try {
				const parsed: unknown = JSON.parse(raw);
				if (!Array.isArray(parsed)) throw new Error('not a list');
				list = parsed.filter(isStoredBan).map((b) => ({ ...b, builtin: false }));
			} catch {
				if (!this.#warned) this.warn('global_settings.banned_songs is not a ban list; reading it as empty');
				this.#warned = true;
			}
		}
		this.#songs = list.filter((b) => b.key !== BUILTIN_BAN.key);
		return this.#songs;
	}

	/** The admin let Sweet Caroline through (#3583); off unless they did. */
	builtinAllowed(): boolean {
		return (this.#builtinAllowed ??= this.settings.getBuiltinBanAllowed());
	}

	/** On: the built-in song is searched and queued like any other. Off: banned again. */
	setBuiltinAllowed(allowed: unknown): BanWrite<boolean> {
		if (typeof allowed !== 'boolean') return { ok: false, code: 'bad_request' };
		this.settings.setBuiltinBanAllowed(allowed);
		this.#builtinAllowed = allowed;
		this.#rev++;
		return { ok: true, value: allowed };
	}

	/** Whose card a banned song gets, or null when it is not banned. */
	shameOfKey(key: string): BanShame | null {
		if (key === BUILTIN_BAN.key) return this.builtinAllowed() ? null : 'builtin';
		return this.songs().some((b) => b.key === key) ? 'custom' : null;
	}

	/** A library or online song, by its raw title and artist and by its canonical ones. */
	shameOf(m: Pick<Media, 'title' | 'artist' | 'titleCanonical' | 'artistCanonical'>): BanShame | null {
		const raw = this.shameOfKey(banKey(m.title, m.artist ?? ''));
		if (raw || (!m.titleCanonical && !m.artistCanonical)) return raw;
		return this.shameOfKey(banKey(m.titleCanonical ?? m.title, m.artistCanonical ?? m.artist ?? ''));
	}

	admin(): BannedSongsAdmin {
		return {
			builtin: BUILTIN,
			builtinAllowed: this.builtinAllowed(),
			songs: this.songs(),
			phrases: this.phrases()
		};
	}

	add(rawTitle: string, rawArtist: string, now: number): BanWrite<BannedSong> {
		// As a library rename: no control characters, one space between words (#4748).
		const [title, artist] = [foldText(rawTitle), foldText(rawArtist)];
		const key = banKey(title, artist);
		if (!hasTitle(key)) return { ok: false, code: 'bad_request' };
		if (key === BUILTIN_BAN.key) {
			// Let through, its Ban in A-26's search bans it again: the switch goes back off (#3583).
			if (!this.builtinAllowed()) return { ok: false, code: 'duplicate', detail: { builtin: 'true' } };
			this.setBuiltinAllowed(false);
			return { ok: true, value: BUILTIN };
		}
		const songs = this.songs();
		if (songs.some((b) => b.key === key)) return { ok: false, code: 'duplicate' };
		if (songs.length >= BANNED_SONGS_MAX)
			return { ok: false, code: 'bad_request', detail: { max: String(BANNED_SONGS_MAX) } };
		const song: BannedSong = {
			key,
			title,
			artist,
			builtin: false,
			addedAt: new Date(now).toISOString()
		};
		this.#writeSongs([song, ...songs]);
		return { ok: true, value: song };
	}

	remove(key: string): BanWrite<BannedSong> {
		if (key === BUILTIN_BAN.key) return { ok: false, code: 'forbidden' };
		const songs = this.songs();
		const song = songs.find((b) => b.key === key);
		if (!song) return { ok: false, code: 'not_found' };
		this.#writeSongs(songs.filter((b) => b !== song));
		return { ok: true, value: song };
	}

	/** The headline pool; an unset or unreadable column is the defaults. */
	phrases(): string[] {
		const raw = this.settings.getBanColumns().shamePhrases;
		if (raw === null) return [...DEFAULT_SHAME_PHRASES];
		try {
			const parsed: unknown = JSON.parse(raw);
			if (Array.isArray(parsed) && parsed.length && parsed.every((p) => typeof p === 'string')) return parsed;
		} catch {
			// Unreadable reads as the defaults, like every other settings read.
		}
		return [...DEFAULT_SHAME_PHRASES];
	}

	/** Trims each line and drops empty and duplicate ones; 1 to SHAME_PHRASES_MAX lines of at most SHAME_PHRASE_MAX. */
	setPhrases(input: unknown): BanWrite<string[]> {
		if (!Array.isArray(input) || !input.every((p) => typeof p === 'string')) return { ok: false, code: 'bad_request' };
		const trimmed = (input as string[]).map((p) => p.trim());
		// The index is the admin's own line, as sent, so A-26 can point at it.
		const long = trimmed.findIndex((p) => [...p].length > SHAME_PHRASE_MAX);
		if (long >= 0) return { ok: false, code: 'bad_request', detail: { index: String(long) } };
		const lines = [...new Set(trimmed.filter(Boolean))];
		if (lines.length === 0) return { ok: false, code: 'bad_request' };
		// The cap, as the ban list's 200th says it, so A-26 names it instead of the length rule (#4906).
		if (lines.length > SHAME_PHRASES_MAX)
			return { ok: false, code: 'bad_request', detail: { max: String(SHAME_PHRASES_MAX) } };
		this.settings.setBanColumn('shamePhrases', JSON.stringify(lines));
		this.#rev++;
		return { ok: true, value: lines };
	}

	resetPhrases(): string[] {
		this.settings.setBanColumn('shamePhrases', null);
		this.#rev++;
		return [...DEFAULT_SHAME_PHRASES];
	}

	#writeSongs(songs: BannedSong[]): void {
		this.settings.setBanColumn('bannedSongs', JSON.stringify(songs.map(({ builtin: _b, ...b }) => b)));
		this.#songs = songs;
		this.#rev++;
	}
}

/** The app's ban list, made on first use for an app built without one. */
export function bansOf(app: { bans?: BanList; settings: SettingsRepository }): BanList {
	return (app.bans ??= new BanList(app.settings));
}

function isStoredBan(b: unknown): b is BannedSong {
	const r = b as Partial<BannedSong> | null;
	return !!r && typeof r.key === 'string' && typeof r.title === 'string' && typeof r.artist === 'string';
}
