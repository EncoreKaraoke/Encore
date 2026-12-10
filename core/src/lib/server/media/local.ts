// Local library resolver — scans a media directory and serves FTS-ranked matches.
// Uses a SQLite FTS5 virtual table for ranked full-text search over title/artist.

import { Database } from 'bun:sqlite';
import type { MediaResolver, SearchResult } from './resolver';
import type { FileTags } from './duration';

export interface LocalTrack {
	sourceRef: string; // relative file path / key under MEDIA_DIR
	title: string;
	artist?: string;
	durationSec: number;
}

/**
 * Keep only the tracks whose file is actually on disk. `exists` is injected so this is pure and
 * testable without a filesystem. Indexing a missing file is worse than indexing nothing: it is a
 * searchable, queueable, processable song that CANNOT work, and a failed terminal job never clears
 * the phone's "processing" state — a song you cannot see is a smaller problem than one that lies.
 */
export function presentTracks(tracks: LocalTrack[], exists: (sourceRef: string) => boolean): LocalTrack[] {
	return tracks.filter((t) => exists(t.sourceRef));
}

/** Extensions the media route can already serve; anything else in the folder is not a track. */
const LIBRARY_EXTS = new Set(['mp4', 'm4a', 'mp3', 'wav', 'webm', 'opus', 'flac']);

/** PURE. `Artist - Title.mp4` is the convention a drop-in folder actually uses, so the hyphen is the seam;
 *  a name without one is all title, and inventing an artist from a folder name would be a guess. */
export function trackNameFromFile(fileName: string): { title: string; artist?: string } {
	const stem = fileName
		.replace(/\.[^.]+$/, '')
		.replace(/[_]+/g, ' ')
		.trim();
	const split = /^(.+?)\s+-\s+(.+)$/.exec(stem);
	if (!split) return { title: stem };
	return { artist: split[1]!.trim(), title: split[2]!.trim() };
}

/**
 * Turn the files under MEDIA_DIR/library into indexable tracks. `probe` is injected for the same reason
 * `exists` is above — so this is testable without ffmpeg or a filesystem.
 *
 * A file whose duration cannot be read is SKIPPED, not indexed at zero. That follows `presentTracks`'s rule:
 * a song that cannot work is worse than a song that is absent, and an unmeasurable file is one whose
 * playability is unproven. It is also what makes the placeholder-stub fixture fail loudly instead of
 * indexing four zero-length songs.
 */
export async function scanLibrary(
	files: string[],
	probe: (sourceRef: string) => Promise<{ durationSec: number; tags?: FileTags } | null>
): Promise<{ tracks: LocalTrack[]; skipped: string[] }> {
	const media = files.filter((file) => LIBRARY_EXTS.has(file.split('.').pop()?.toLowerCase() ?? ''));
	// A few probes at a time (#1657): one by one made a big library slow, and all at once would fork that many ffmpegs.
	const probed = new Array<Awaited<ReturnType<typeof probe>>>(media.length);
	let next = 0;
	let failed: { error: unknown } | null = null;
	const lane = async () => {
		while (next < media.length && !failed) {
			const i = next++;
			try {
				probed[i] = await probe(`library/${media[i]}`);
			} catch (error) {
				failed ??= { error };
			}
		}
	};
	// A throw stops every lane taking more and fails the scan only once all have stopped, so the next scan never overlaps
	// probes this one left running (#1713).
	await Promise.all(Array.from({ length: Math.min(SCAN_PROBES_AT_ONCE, media.length) }, lane));
	if (failed) throw (failed as { error: unknown }).error;

	const tracks: LocalTrack[] = [];
	const skipped: string[] = [];
	media.forEach((file, i) => {
		const got = probed[i];
		if (!got) return void skipped.push(file);
		// The file's own tags name it first, when they name both artist and title; else its `Artist - Title` name.
		const { artist, title } = got.tags ?? {};
		const name = artist && title ? { artist, title } : trackNameFromFile(file);
		tracks.push({ sourceRef: `library/${file}`, durationSec: got.durationSec, ...name });
	});
	return { tracks, skipped };
}

/** How many ffmpeg probes one scan runs at once. */
export const SCAN_PROBES_AT_ONCE = 4;

/**
 * `probe`, remembered per file while its size and mtime stay the same, so a rescan of an unchanged library runs no
 * ffmpeg at all (#1657). Only a reading is remembered: a file that could not be read (or a box with no ffmpeg yet)
 * is probed again next scan, as before. A `stat` of null skips the memo. `keepOnly` forgets every file not in the
 * folder any more, so a churning library does not grow the memo for the life of the process (#1713).
 */
export function rememberedProbe<T>(
	stat: (sourceRef: string) => { size: number; mtimeMs: number } | null,
	probe: (sourceRef: string) => Promise<T | null>
): ((sourceRef: string) => Promise<T | null>) & { keepOnly: (sourceRefs: Iterable<string>) => void } {
	const memo = new Map<string, { key: string; result: T }>();
	const remembered = async (sourceRef: string) => {
		const s = stat(sourceRef);
		if (!s) return probe(sourceRef);
		const key = `${s.size}:${s.mtimeMs}`;
		const hit = memo.get(sourceRef);
		if (hit?.key === key) return hit.result;
		const result = await probe(sourceRef);
		if (result === null) memo.delete(sourceRef);
		else memo.set(sourceRef, { key, result });
		return result;
	};
	const keepOnly = (sourceRefs: Iterable<string>) => {
		const keep = new Set(sourceRefs);
		for (const ref of memo.keys()) if (!keep.has(ref)) memo.delete(ref);
	};
	return Object.assign(remembered, { keepOnly });
}

/** A character the unicode61 tokenizer will actually index. A term made only of punctuation tokenizes to NOTHING, and
 * an empty FTS5 phrase (`""`) is a syntax error in its own right, so such terms are dropped rather than quoted. */
const TOKEN_CHAR = /[\p{L}\p{N}]/u;

/**
 * A prefix query over every term, each one QUOTED. The quoting is the whole point: inside a double-quoted FTS5 string
 * every character is literal text to be tokenized, so `(`, `:`, `*`, `^` and the bare AND/OR/NOT/NEAR keywords lose
 * their syntactic meaning. Unquoted, they kept it — `sam (live)` and `nirvana: mtv` were SYNTAX ERRORS, which threw
 * from `.all()`, and `safeSearch` in /api/search catches a dead resolver so the whole local library silently returned
 * nothing. A punctuated query therefore dropped every local song and looked like an empty library rather than a
 * failure. The old `replace(/["']/g, '')` addressed only the two quote characters, and stripping the apostrophe was
 * itself a miss: `dont*` does not match the `don` + `t` tokens FTS5 indexes for "don't".
 *
 * `"term"*` is a phrase-prefix query, so the `*` MUST sit outside the closing quote — inside, it is just an asterisk
 * to tokenize away. A literal `"` inside a string doubles, per FTS5.
 */
export function ftsPrefixQuery(query: string): string {
	return query
		.split(/\s+/)
		.filter((t) => TOKEN_CHAR.test(t))
		.map((t) => `"${t.replace(/"/g, '""')}"*`)
		.join(' ');
}

export class LocalLibrary implements MediaResolver {
	readonly kind = 'local' as const;
	#fts: Database;

	constructor() {
		// dedicated in-memory FTS index (rebuilt from disk scan on boot / refresh)
		this.#fts = new Database(':memory:');
		this.#fts.exec(
			`CREATE VIRTUAL TABLE tracks USING fts5(source_ref UNINDEXED, title, artist, duration_sec UNINDEXED);`
		);
	}

	/** The files held at the last "Look for new files", or at the first scan before any (#1657). */
	#lastLook: Set<string> | null = null;

	/** The last scan's files it could not read, for A-11's toast (#5200). */
	#skipped: string[] = [];

	/** Replace the index with a fresh set (called after a disk scan). */
	index(tracks: LocalTrack[], skipped: string[] = []): void {
		this.#skipped = skipped;
		this.#lastLook ??= new Set(tracks.map((t) => t.sourceRef));
		this.#fts.exec('DELETE FROM tracks;');
		const ins = this.#fts.prepare('INSERT INTO tracks (source_ref, title, artist, duration_sec) VALUES (?, ?, ?, ?)');
		const tx = this.#fts.transaction((rows: LocalTrack[]) => {
			for (const t of rows) ins.run(t.sourceRef, t.title, t.artist ?? '', t.durationSec);
		});
		tx(tracks);
	}

	skipped(): string[] {
		return this.#skipped;
	}

	/** Every indexed file, as a search hit. */
	tracks(): SearchResult[] {
		return (this.#fts.query('SELECT source_ref, title, artist, duration_sec FROM tracks').all() as TrackRow[]).map(
			hitOf
		);
	}

	/** How many files the index holds. */
	count(): number {
		return (this.#fts.query('SELECT count(*) AS n FROM tracks').get() as { n: number }).n;
	}

	/** How many files arrived since the last call, whichever scan indexed them: the button's count, which the
	 *  folder watch's own scan cannot zero by getting there first (#1657). */
	addedSinceLastLook(): number {
		const now = (this.#fts.query('SELECT source_ref AS ref FROM tracks').all() as { ref: string }[]).map((r) => r.ref);
		const before = this.#lastLook ?? new Set<string>();
		this.#lastLook = new Set(now);
		return now.filter((ref) => !before.has(ref)).length;
	}

	async search(query: string, limit: number): Promise<SearchResult[]> {
		const match = ftsPrefixQuery(query);
		if (!match) return [];
		const rows = this.#fts
			.prepare(
				`SELECT source_ref, title, artist, duration_sec FROM tracks
				 WHERE tracks MATCH ? ORDER BY bm25(tracks) LIMIT ?`
			)
			.all(match, limit) as TrackRow[];
		return rows.map(hitOf);
	}
}

type TrackRow = { source_ref: string; title: string; artist: string; duration_sec: number };
const hitOf = (r: TrackRow): SearchResult => ({
	source: 'local',
	sourceRef: r.source_ref,
	title: r.title,
	artist: r.artist || undefined,
	durationSec: r.duration_sec
});
