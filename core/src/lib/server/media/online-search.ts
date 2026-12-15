// Searching the online sources and turning each hit into a queue-able `Media` row: one path for the old `GET
// /api/search` and D-36's `GET /api/songs/search?part=online`.
import type { EncoreApp } from '../app';
import { resultToMedia, type MediaResolver, type SearchResult } from './resolver';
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

/** One resolver's results; `failed` when it threw. A dead source (yt-dlp missing, no network) must not fail the whole
 *  search, because the others are still useful. */
async function safeSearch(
	resolver: MediaResolver | undefined,
	q: string
): Promise<{ hits: SearchResult[]; failed: boolean }> {
	if (!resolver) return { hits: [], failed: false };
	try {
		return { hits: await resolver.search(q, PER_SOURCE_LIMIT), failed: false };
	} catch {
		return { hits: [], failed: true };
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
}

/** The sources a search asks and the catalog its hits land in. */
export type OnlineDeps = Pick<EncoreApp, 'localLibrary' | 'media' | 'mediaById' | 'spotify' | 'youtube' | 'ytmusic'>;

/** Ask the online sources (and the local file index) and materialise each hit into a persisted `Media` row. A hit
 *  already in the catalog (by origin) is that row, never a second one. */
export async function searchOnline(app: OnlineDeps, q: string, only: string | null): Promise<OnlineHits> {
	const wants = (source: string) => (only ? only === 'all' || only === source : DEFAULT_SOURCES.has(source));
	const asked = [
		wants('youtube') ? app.youtube : undefined,
		// YouTube MUSIC: the catalog's song entities (real artist, album, duration). Same `source: 'youtube'`
		// identity, so a song found here dedupes against the same video found by ytsearch.
		wants('ytmusic') ? app.ytmusic : undefined,
		wants('local') ? app.localLibrary : undefined,
		// Spotify is a SEARCH/metadata source only: a spotify-sourced media is never processable
		// (`isProcessableSource`). No-op when its creds are unset.
		wants('spotify') ? app.spotify : undefined
	];
	const [yt, ytm, local, spotify] = await Promise.all(asked.map((r) => safeSearch(r, q)));
	const tried = [yt!, ytm!, local!, spotify!].filter((_, i) => asked[i]);
	const reached = tried.length === 0 || tried.some((r) => !r.failed);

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
	return { media, reached };
}
