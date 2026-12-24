// YouTube resolver — keyless search via yt-dlp (no API key; matches the self-host ethos), with
// graceful degradation when the binary is absent (dev). ARCHITECTURE §2 default. Results
// cached + deduped by query so re-typing a song is free.
//  The actual yt-dlp invocation is injected (`runSearch`) so this unit-tests without the binary.

import { offsetFrom, type PageAt, type Paged, type PagedResolver, type SearchResult } from './resolver';
import { musicFrom, type MusicPage, type MusicPages } from './ytmusic';

export type YtSearchBackend = (query: string, limit: number) => Promise<SearchResult[]>;

interface CacheEntry {
	at: number;
	results: SearchResult[];
}

export class YouTubeResolver implements PagedResolver {
	readonly kind = 'youtube' as const;
	#backend: YtSearchBackend;
	#cache = new Map<string, CacheEntry>();
	#ttlMs: number;
	#now: () => number;
	#inflight = new Map<string, Promise<SearchResult[]>>();
	#pages: MusicPages | undefined;
	#pageCache = new Map<string, { at: number; page: Promise<MusicPage> }>();

	/** `pages`: the source's own continuation pages (YouTube Music); without them, `from` pages by offset (ytsearch). */
	constructor(backend: YtSearchBackend, opts: { ttlMs?: number; now?: () => number; pages?: MusicPages } = {}) {
		this.#backend = backend;
		this.#ttlMs = opts.ttlMs ?? 5 * 60_000;
		this.#now = opts.now ?? Date.now;
		this.#pages = opts.pages;
	}

	/** Up to `limit` hits from `start` on, and where the ones after them start. */
	async from(query: string, start: PageAt, limit: number): Promise<Paged> {
		const pages = this.#pages;
		if (!pages || !query.trim()) return offsetFrom(this, query, start, limit);
		return musicFrom((q, token) => this.#page(pages, q, token), query.trim(), start, limit);
	}

	/** One continuation page, cached like `search` (the promise itself, so concurrent asks share one fetch). */
	#page(pages: MusicPages, query: string, token: string | undefined): Promise<MusicPage> {
		const key = `${query.toLowerCase()}#${token ?? ''}`;
		const hit = this.#pageCache.get(key);
		if (hit && this.#now() - hit.at < this.#ttlMs) return hit.page;
		const page = pages(query, token);
		this.#pageCache.set(key, { at: this.#now(), page });
		page.catch(() => this.#pageCache.delete(key));
		return page;
	}

	async search(query: string, limit: number): Promise<SearchResult[]> {
		const key = `${query.trim().toLowerCase()}#${limit}`;
		if (!key.replace(/#\d+$/, '')) return [];

		const hit = this.#cache.get(key);
		if (hit && this.#now() - hit.at < this.#ttlMs) return hit.results;

		// dedupe concurrent identical queries (a single keystroke burst) into one backend call
		const existing = this.#inflight.get(key);
		if (existing) return existing;

		const p = this.#backend(query.trim(), limit)
			.then((results) => {
				this.#cache.set(key, { at: this.#now(), results });
				return results;
			})
			.finally(() => this.#inflight.delete(key));
		this.#inflight.set(key, p);
		return p;
	}

	/** test/diagnostic: current cache size */
	get cacheSize(): number {
		return this.#cache.size;
	}
}
