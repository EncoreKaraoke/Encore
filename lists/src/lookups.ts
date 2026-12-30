// The lists service's lookups (#6104): an outside track's one strict YouTube Music lookup, queued and kept. A track
// with no answer yet is queued and `pending`; its answer is kept 30 days under `trackKey` (a hash), a failed lookup
// not at all. The library check is core's: it asks only for tracks its library doesn't have. See
// docs/arch/06-lists.md#5-one-matcher-whatever-the-provider.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hitMatches, trackKey } from './match';
import type { ExternalTrack } from './types';
import type { MusicHit } from './ytmusic';

export type MatchAnswer = { state: 'matched'; hit: MusicHit } | { state: 'miss' } | { state: 'pending' };

/** A kept answer: the top hit when it matched, never the track (Deezer's terms allow no local copy of a list). */
export interface MatchRow {
	state: 'matched' | 'miss';
	hit?: MusicHit;
	at: number;
}

export interface MatchStore {
	get(key: string): MatchRow | undefined;
	/** Keeps `row` under `key`, and drops every row from before `olderThan`. */
	put(key: string, row: MatchRow, olderThan: number): void;
}

/** A song search: YouTube Music's in the service, core's own resolver over it in process. */
export type Search = (
	query: string,
	limit: number
) => Promise<readonly (Omit<MusicHit, 'source'> & { source: string })[]>;

export interface LookupDeps {
	search: Search;
	now: () => number;
	store: MatchStore;
}

export const KEEP_MS = 30 * 86_400_000;
/** At most this many lookups at once, across every list: each is a YouTube Music request. */
const CONCURRENCY = 2;
/** The hits one lookup reads; only the first can match. */
const HITS = 5;

export class Lookups {
	#deps: LookupDeps;
	#queue: ExternalTrack[] = [];
	#queued = new Set<string>();
	#running = 0;
	/** Settles when the queue is empty: tests and a caller that must wait. */
	#idle: Promise<void> = Promise.resolve();
	#done: () => void = () => {};

	constructor(deps: LookupDeps) {
		this.#deps = deps;
	}

	/** What a track is now: its kept answer, else queued for one lookup and `pending`. */
	answer(t: ExternalTrack): MatchAnswer {
		const key = trackKey(t);
		const row = this.#deps.store.get(key);
		if (row && this.#deps.now() - row.at < KEEP_MS) {
			if (row.state === 'matched' && row.hit) return { state: 'matched', hit: row.hit };
			if (row.state === 'miss') return { state: 'miss' };
		}
		if (!this.#queued.has(key)) {
			this.#queued.add(key);
			this.#queue.push(t);
			this.#pump();
		}
		return { state: 'pending' };
	}

	/** Resolves once nothing is queued or running. */
	idle(): Promise<void> {
		return this.#idle;
	}

	#pump(): void {
		if (this.#running === 0 && this.#queue.length) this.#idle = new Promise((resolve) => (this.#done = resolve));
		while (this.#running < CONCURRENCY && this.#queue.length) {
			const t = this.#queue.shift()!;
			this.#running++;
			void this.#lookup(t).finally(() => {
				this.#running--;
				this.#queued.delete(trackKey(t));
				if (this.#queue.length) this.#pump();
				else if (this.#running === 0) this.#done();
			});
		}
	}

	async #lookup(t: ExternalTrack): Promise<void> {
		let hits: Awaited<ReturnType<Search>>;
		try {
			hits = await this.#deps.search(`${t.artist} ${t.title}`, HITS);
		} catch {
			// No answer is not a miss: nothing is kept, and the next ask looks again.
			return;
		}
		const top = hits[0];
		const now = this.#deps.now();
		const row: MatchRow =
			top && top.source === 'youtube' && hitMatches(top, t)
				? { state: 'matched', hit: musicHit(top), at: now }
				: { state: 'miss', at: now };
		this.#deps.store.put(trackKey(t), row, now - KEEP_MS);
	}
}

/** The hit's own fields, nothing else a search result carried. */
const musicHit = (h: Omit<MusicHit, 'source'>): MusicHit => ({
	source: 'youtube',
	sourceRef: h.sourceRef,
	title: h.title,
	...(h.artist ? { artist: h.artist } : {}),
	durationSec: h.durationSec,
	...(h.thumbnail ? { thumbnail: h.thumbnail } : {}),
	...(h.viewCount !== undefined ? { viewCount: h.viewCount } : {})
});

/** Answers kept in memory only: core's in-process lists, and tests. */
export function memoryStore(): MatchStore & { rows: Map<string, MatchRow> } {
	const rows = new Map<string, MatchRow>();
	return {
		rows,
		get: (key) => rows.get(key),
		put: (key, row, olderThan) => {
			for (const [k, r] of rows) if (r.at < olderThan) rows.delete(k);
			rows.set(key, row);
		}
	};
}

const isRow = (r: unknown): r is MatchRow => {
	if (!r || typeof r !== 'object') return false;
	const { state, at, hit } = r as Record<string, unknown>;
	if (typeof at !== 'number' || (state !== 'miss' && state !== 'matched')) return false;
	if (state === 'miss') return hit === undefined;
	const h = hit as Record<string, unknown> | undefined;
	return (
		!!h &&
		h.source === 'youtube' &&
		typeof h.sourceRef === 'string' &&
		typeof h.title === 'string' &&
		typeof h.durationSec === 'number'
	);
};

/** Answers kept in `matches.json` in the data directory: read once, written whole (a second after the last change)
 *  or not at all. A file that doesn't parse is an empty cache. */
export function fileStore(dir: string, delayMs = 1000): MatchStore & { flush(): void } {
	const file = join(dir, 'matches.json');
	const mem = memoryStore();
	try {
		const doc: unknown = JSON.parse(readFileSync(file, 'utf8'));
		const rows = doc && typeof doc === 'object' ? (doc as { rows?: unknown }).rows : undefined;
		if (rows && typeof rows === 'object')
			for (const [k, r] of Object.entries(rows)) if (/^[0-9a-f]{64}$/.test(k) && isRow(r)) mem.rows.set(k, r);
	} catch {
		// no file yet, or not one we wrote
	}
	let timer: ReturnType<typeof setTimeout> | undefined;
	const flush = () => {
		clearTimeout(timer);
		timer = undefined;
		const tmp = `${file}.tmp-${process.pid}`;
		writeFileSync(tmp, JSON.stringify({ v: 1, rows: Object.fromEntries(mem.rows) }), { mode: 0o600 });
		renameSync(tmp, file);
	};
	return {
		get: mem.get,
		put: (key, row, olderThan) => {
			mem.put(key, row, olderThan);
			timer ??= setTimeout(flush, delayMs);
			timer.unref?.();
		},
		flush
	};
}
