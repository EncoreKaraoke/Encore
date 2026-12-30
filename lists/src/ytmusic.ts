// YouTube Music's song search: keyless, against music.youtube.com's own InnerTube API. The lists service's lookups
// (`lookups.ts`) ask it for a track's top hit, and core's online search pages through it (core's `media/ytmusic.ts`).
//
// WHY A SECOND YOUTUBE SEARCH EXISTS. `ytsearch` (core's ytdlp.ts) searches ALL of YouTube: official videos,
// lyric-video reuploads, hour loops, live cuts — the uploader is the `artist`, so a hit reads
// "Never Be Alone — Tasty" (the channel), not the artist. YouTube Music's `songs` filter returns the
// MUSIC CATALOG entity: the real artist, the album, the track duration — the row a singer actually
// wants to pick from. Measured on the same query, yt-dlp's flat music-search output carries only
// id+title (its extractor does not enrich stub entries), while one InnerTube POST returns everything —
// and in one HTTP round-trip instead of a subprocess.
//
// IDENTITY: results are `source: 'youtube'`. A music hit IS a YouTube video id — the fetcher, the
// thumbnail derivation, retention and origin-dedupe all already speak that identity, and giving it a
// new `source` would split the same video into two library rows. WHERE a hit was found is not part of
// WHAT it is.
//
// INNERTUBE IS UNOFFICIAL and the response shape can move. Every read below is defensive: a row that
// does not parse is dropped, an empty page returns [], and every caller tolerates a dead source. The `WEB_REMIX`
// client context and the `params` filter blob ("songs only") are the same constants ytmusicapi has shipped for years.

/** One song row, as core's search results carry it. */
export interface MusicHit {
	source: 'youtube';
	/** The YouTube video id. */
	sourceRef: string;
	title: string;
	artist?: string;
	/** 0 when the row shows no length. */
	durationSec: number;
	thumbnail?: string;
	/** Plays as the row shows them. Display-only. */
	viewCount?: number;
}

const SEARCH_URL = 'https://music.youtube.com/youtubei/v1/search?prettyPrint=false';

//: The InnerTube "songs" filter. Base64 of a protobuf the web client sends when you click the Songs
//: chip; without it the response mixes albums, playlists, artists and videos.
const SONGS_FILTER = 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D';

const CLIENT_CONTEXT = {
	client: { clientName: 'WEB_REMIX', clientVersion: '1.20250219.01.00', hl: 'en' }
};

/** A video's 16:9 frame, as core's `ytThumbnailUrl` makes it. */
const frameOf = (videoId: string) => `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg`;

/** "4:20" | "1:02:03" -> seconds; anything else -> undefined. */
export function parseDuration(text: string): number | undefined {
	const parts = text.trim().split(':');
	if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return undefined;
	return parts.reduce((total, p) => total * 60 + Number(p), 0);
}

/** "827K plays" | "1.2M plays" | "263 plays" -> a number; anything else -> undefined. Display-only. */
export function parsePlays(text: string): number | undefined {
	const m = /^([\d.,]+)\s*([KMB])?\s*plays?$/i.exec(text.trim());
	if (!m) return undefined;
	const scale = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] ?? '').toUpperCase() as 'K' | 'M' | 'B'] ?? 1;
	const n = Number((m[1] ?? '').replace(/,/g, ''));
	return Number.isFinite(n) ? Math.round(n * scale) : undefined;
}

// InnerTube JSON has no schema to type against, so it stays `unknown` and is narrowed at each read (#5464): a
// missing or odd field drops one row, never the page.

/** `node.k1.k2…`, or undefined where a step is not an object. */
function at(node: unknown, ...path: string[]): unknown {
	let v = node;
	for (const k of path) v = v !== null && typeof v === 'object' ? Reflect.get(v, k) : undefined;
	return v;
}
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Every `key`-valued object anywhere under `node`, depth-first. InnerTube nests renderers many levels
 * deep and moves them between releases; searching by key is what survives reshuffles. */
function collect(node: unknown, key: string, out: unknown[] = []): unknown[] {
	if (Array.isArray(node)) for (const v of node) collect(v, key, out);
	else if (node && typeof node === 'object') {
		if (key in node) out.push(Reflect.get(node, key));
		for (const v of Object.values(node)) collect(v, key, out);
	}
	return out;
}

const runsText = (col: unknown): string[] =>
	list(at(col, 'musicResponsiveListItemFlexColumnRenderer', 'text', 'runs')).map((r) => String(at(r, 'text') ?? ''));

/** Split a flex column's runs on the " • " separator runs the web client renders between fields. */
function segments(runs: string[]): string[][] {
	const out: string[][] = [[]];
	for (const run of runs) {
		if (/^\s*•\s*$/.test(run)) out.push([]);
		else out[out.length - 1]?.push(run);
	}
	return out.filter((s) => s.length > 0);
}

/** A cover this many px wide or more is sharp in the 44 px Sing box on a 2x phone. */
const COVER_MIN_PX = 88;

/**
 * The row's own square album cover (#1465), not the video's 16:9 frame: the smallest one sharp enough at
 * `COVER_MIN_PX`, else the largest. Undefined when the row lists none, so the caller falls back to the frame.
 */
function coverOf(row: unknown): string | undefined {
	const sized = list(at(row, 'thumbnail', 'musicThumbnailRenderer', 'thumbnail', 'thumbnails'))
		.map((t) => ({ url: at(t, 'url'), width: at(t, 'width') }))
		.filter((t): t is { url: string; width: unknown } => typeof t.url === 'string' && t.url.startsWith('https://'))
		.map((t) => ({ url: t.url, width: typeof t.width === 'number' ? t.width : 0 }))
		.sort((a, b) => a.width - b.width);
	return (sized.find((t) => t.width >= COVER_MIN_PX) ?? sized.at(-1))?.url;
}

/** The parse half, pure and hermetically testable: an InnerTube search response -> song rows. */
export function parseMusicSearch(doc: unknown, limit: number): MusicHit[] {
	const out: MusicHit[] = [];
	for (const row of collect(doc, 'musicResponsiveListItemRenderer')) {
		if (out.length >= limit) break;
		const videoId = collect(row, 'videoId')[0];
		if (typeof videoId !== 'string' || !videoId) continue;
		const cols = list(at(row, 'flexColumns')).map(runsText);
		const title = (cols[0] ?? []).join('').trim();
		if (!title) continue;

		// Column 1 is "artist(s) • album • duration"; artists can span several runs ("A, B & C").
		const meta = segments(cols[1] ?? []);
		const artist = meta[0]?.join('').trim() || undefined;
		const last = meta[meta.length - 1]?.join('').trim() ?? '';
		const durationSec = parseDuration(last);
		const plays = (cols[2] ?? []).map(parsePlays).find((n) => n !== undefined);

		out.push({
			source: 'youtube',
			sourceRef: videoId,
			title,
			artist,
			// A row with no parseable duration still lists — duration is display + probe-verified later.
			durationSec: durationSec ?? 0,
			thumbnail: coverOf(row) ?? frameOf(videoId),
			viewCount: plays
		});
	}
	return out;
}

/** The songs shelf's continuation token, or undefined on its last page. */
export function parseContinuation(doc: unknown): string | undefined {
	const token = at(collect(doc, 'nextContinuationData')[0], 'continuation');
	return typeof token === 'string' && token ? token : undefined;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** The fetch half: the first page of songs for `query` (about 20 rows), or the page `token` continues to, and the
 *  token for the page after it. */
export function innerTubeMusicPages(fetchImpl: FetchLike = fetch) {
	return async (query: string, token?: string): Promise<{ hits: MusicHit[]; next?: string }> => {
		const ask = token ? { continuation: token } : { query, params: SONGS_FILTER };
		const res = await fetchImpl(SEARCH_URL, {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				// InnerTube 403s requests without a plausible web origin.
				origin: 'https://music.youtube.com',
				'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'
			},
			body: JSON.stringify({ context: CLIENT_CONTEXT, ...ask })
		});
		if (!res.ok) return { hits: [] };
		const doc = await res.json();
		return { hits: parseMusicSearch(doc, Infinity), next: parseContinuation(doc) };
	};
}

/** The first page's top `limit` for `query`. */
export function innerTubeMusicSearch(fetchImpl: FetchLike = fetch) {
	const pages = innerTubeMusicPages(fetchImpl);
	return async (query: string, limit: number): Promise<MusicHit[]> => (await pages(query)).hits.slice(0, limit);
}
