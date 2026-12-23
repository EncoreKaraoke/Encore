// Searching the online sources and turning each hit into a queue-able `Media` row: one path for the old `GET
// /api/search` and D-36's `GET /api/songs/search?part=online`.
import type { EncoreApp } from '../app';
import {
	offsetFrom,
	resultToMedia,
	type MediaResolver,
	type PageAt,
	type PagedResolver,
	type SearchResult
} from './resolver';
import { ulid, type Media } from '../../contract';

const PER_SOURCE_LIMIT = 12;

/**
 * What a search with no `?source=` asks. NOTE WHAT IS ABSENT: plain all-of-YouTube `ytsearch`.
 *
 * WHAT IS GAINED, measured: the real performer instead of a channel name ("The Black Eyed Peas", not
 * "Tasty"), the track duration instead of a video length, and a median 459 ms against 1628 ms — ytsearch
 * spawns a yt-dlp subprocess, and on one probe it was killed at its 10 s timeout and returned nothing
 * at all where ytmusic answered.
 *
 * WHAT IS LOST, equally measured: the `songs` filter NEVER RETURNS EMPTY (`zzzzzzznotasongzzzzzz` answers with
 * "A Million Laughing Emoji's"), and against a specific upload the catalog substitutes a catalog entity:
 * `bohemian rhapsody live aid 1985 full` leads with a 148 s studio-soundtrack cut, where ytsearch finds the actual
 * performance. That is why widening a search online is never gated on an empty result.
 *
 * `local` and `spotify` STAY IN THE DEFAULT: local files are the user's OWN media in a separate disk-scan FTS index,
 * and the catalog's own matcher is strictly weaker. `?source=all` is the escape hatch that adds `ytsearch` back.
 */
export const DEFAULT_SOURCES = new Set(['ytmusic', 'local', 'spotify']);

/** A song's ORIGIN identity — the pair `Media.sourceRef` is immutable for. NUL-joined, since neither half can contain one. */
export const originKey = (source: string, sourceRef: string): string => `${source}\u0000${sourceRef}`;

/** Each library file the catalog has no row for yet, as one: A-11 lists it as made when picked (#5200), where before
 *  only a guest's search made its row. Returns the rows it made. */
export function materialiseLocal(
	tracks: SearchResult[],
	mediaById: Map<string, Media>,
	upsert: (m: Media) => void
): Media[] {
	const known = new Set([...mediaById.values()].map((m) => originKey(m.source, m.sourceRef)));
	return tracks.flatMap((r) => {
		if (known.has(originKey(r.source, r.sourceRef))) return [];
		const m = resultToMedia(ulid(), r);
		mediaById.set(m.id, m);
		upsert(m);
		return [m];
	});
}

/** The sources one search asks, in the cursor's names. */
const SOURCES = ['youtube', 'ytmusic', 'local', 'spotify'] as const;
type SourceKey = (typeof SOURCES)[number];

/** NEW-04: where page `page` of one online search starts, per source. A source with no entry has nothing left. */
export interface OnlineCursor {
	page: number;
	at: Partial<Record<SourceKey, PageAt>>;
}

/** Pages one search can reach. Offset paging asks for every row already sent again, and Spotify answers at most 50. */
export const ONLINE_PAGES = 4;
const TOKEN_MAX = 4096;
const START: PageAt = { token: null, skip: 0 };

export const encodeCursor = (c: OnlineCursor): string => Buffer.from(JSON.stringify(c)).toString('base64url');

/** `page` pages in, a source has sent at most `page * PER_SOURCE_LIMIT` rows, so a larger `skip` is forged: it would
 *  make offset paging ask a source for many times a real page. */
const isPageAt = (v: unknown, page: number): v is PageAt => {
	if (!v || typeof v !== 'object') return false;
	const { token, skip } = v as Record<string, unknown>;
	const tokenOk = token === null || (typeof token === 'string' && token.length > 0 && token.length <= TOKEN_MAX);
	return tokenOk && Number.isInteger(skip) && (skip as number) >= 0 && (skip as number) <= page * PER_SOURCE_LIMIT;
};

/** A cursor from the client, or null when it is not one this server wrote (a trust boundary: every field checked). */
export function decodeCursor(raw: string): OnlineCursor | null {
	let v: unknown;
	try {
		v = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
	} catch {
		return null;
	}
	if (!v || typeof v !== 'object') return null;
	const { page, at } = v as Record<string, unknown>;
	if (!Number.isInteger(page) || (page as number) < 1 || (page as number) >= ONLINE_PAGES) return null;
	if (!at || typeof at !== 'object' || Array.isArray(at)) return null;
	const n = page as number;
	const entries = Object.entries(at);
	if (entries.length === 0 || entries.some(([k, p]) => !SOURCES.includes(k as SourceKey) || !isPageAt(p, n)))
		return null;
	return { page: n, at: at as OnlineCursor['at'] };
}

const isPaged = (r: MediaResolver): r is PagedResolver => typeof (r as Partial<PagedResolver>).from === 'function';

/** One resolver's page from `start`; `failed` when it threw. A dead source (yt-dlp missing, no network) must not fail
 *  the whole search, because the others are still useful, and it keeps its place for the next page. */
async function safePage(
	resolver: MediaResolver | undefined,
	q: string,
	start: PageAt | undefined
): Promise<{ hits: SearchResult[]; next: PageAt | null; failed: boolean; asked: boolean }> {
	if (!resolver || !start) return { hits: [], next: null, failed: false, asked: false };
	try {
		const got = isPaged(resolver)
			? await resolver.from(q, start, PER_SOURCE_LIMIT)
			: await offsetFrom(resolver, q, start, PER_SOURCE_LIMIT);
		return { ...got, failed: false, asked: true };
	} catch {
		return { hits: [], next: start, failed: true, asked: true };
	}
}

/** Refresh the DISPLAY-ONLY fields (`viewCount`, `thumbnail`) on a song we already know, from a fresh hit. Mutates in
 *  place on purpose: `mediaById` hands out live object references, so replacing the object would leave its readers on
 *  a stale copy. Never touches `stemStatus`, or searching for an already-processed song would un-process it. */
function refreshDisplayFields(existing: Media, r: SearchResult, persist: (m: Media) => void): Media {
	let changed = false;
	if (r.viewCount !== undefined && r.viewCount !== existing.viewCount) {
		existing.viewCount = r.viewCount;
		changed = true;
	}
	if (r.thumbnail && r.thumbnail !== existing.thumbnail) {
		existing.thumbnail = r.thumbnail;
		changed = true;
	}
	// Only write when something moved: a search is up to 12 hits on a debounced keystroke.
	if (changed) persist(existing);
	return existing;
}

export interface OnlineHits {
	/** Every hit as a `Media` row, in the sources' relevance order (music catalog first among new ones). */
	media: Media[];
	/** Whether at least one asked source answered; false when every one threw (no network, no yt-dlp). */
	reached: boolean;
	/** Where the next page starts; absent at the end, or past `ONLINE_PAGES`. */
	next?: OnlineCursor;
}

/** The sources a search asks and the catalog its hits land in. */
export type OnlineDeps = Pick<EncoreApp, 'localLibrary' | 'media' | 'mediaById' | 'spotify' | 'youtube' | 'ytmusic'>;

/** Ask the online sources (and the local file index) and materialise each hit into a persisted `Media` row. A hit
 *  already in the catalog (by origin) is that row, never a second one. `cursor` asks for a later page (NEW-04). */
export async function searchOnline(
	app: OnlineDeps,
	q: string,
	only: string | null,
	cursor?: OnlineCursor
): Promise<OnlineHits> {
	const wants = (source: string) => (only ? only === 'all' || only === source : DEFAULT_SOURCES.has(source));
	const resolvers: Record<SourceKey, MediaResolver | undefined> = {
		youtube: wants('youtube') ? app.youtube : undefined,
		// YouTube MUSIC: the catalog's song entities (real artist, album, duration). Same `source: 'youtube'`
		// identity, so a song found here dedupes against the same video found by ytsearch.
		ytmusic: wants('ytmusic') ? app.ytmusic : undefined,
		local: wants('local') ? app.localLibrary : undefined,
		// Spotify is a SEARCH/metadata source only: a spotify-sourced media is never processable
		// (`isProcessableSource`). No-op when its creds are unset.
		spotify: wants('spotify') ? app.spotify : undefined
	};
	const pages = await Promise.all(SOURCES.map((key) => safePage(resolvers[key], q, cursor ? cursor.at[key] : START)));
	const [yt, ytm, local, spotify] = pages;
	const tried = pages.filter((r) => r.asked);
	const reached = tried.length === 0 || tried.some((r) => !r.failed);
	const page = cursor?.page ?? 0;
	const at = Object.fromEntries(SOURCES.flatMap((key, i) => (pages[i]?.next ? [[key, pages[i].next]] : [])));
	const next = page + 1 < ONLINE_PAGES && Object.keys(at).length > 0 ? { page: page + 1, at } : undefined;

	// ONE index over the catalog, not a full scan per hit. Earliest-inserted wins per origin, and new rows are fed back.
	const byOrigin = new Map<string, Media>();
	for (const m of app.mediaById.values()) {
		const key = originKey(m.source, m.sourceRef);
		if (!byOrigin.has(key)) byOrigin.set(key, m);
	}
	const media = [...local!.hits, ...ytm!.hits, ...yt!.hits, ...spotify!.hits].map((r) => {
		const key = originKey(r.source, r.sourceRef);
		const existing = byOrigin.get(key);
		if (existing) return refreshDisplayFields(existing, r, (m) => app.media.upsert(m));
		const m = resultToMedia(ulid(), r);
		app.mediaById.set(m.id, m);
		byOrigin.set(key, m);
		// Persisted on materialise so the id stays valid across a restart.
		app.media.upsert(m);
		return m;
	});
	return { media, reached, ...(next ? { next } : {}) };
}
