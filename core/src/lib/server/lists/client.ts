// Core's client of the lists service (#6104): the catalog's answers, asked over HTTP at ENCORE_LISTS_URL with the
// service's bearer token. A service that is down, unreachable or answers wrong reads as no outside lists: Discover
// leaves its outside shelves out and nothing else in the room changes. See docs/arch/06-lists.md.
import { readFileSync } from 'node:fs';
import type { AdminListProvider, ListOptions, ListRef, ListShelf, ListShelves } from '../../contract/lists';
import { shelvesFrom } from '../../../../../lists/src/catalog';
import type { BrowseQuery, ExternalTrack } from '../../../../../lists/src/types';

type Env = Record<string, string | undefined>;

const NO_OPTIONS: ListOptions = { kinds: [], byRegion: false, byTag: false, providers: [] };

const isObject = (b: unknown): b is Record<string, unknown> => !!b && typeof b === 'object' && !Array.isArray(b);

export class ListsClient {
	#base: URL | null;
	#env: Env;
	#fetch: typeof fetch;
	#token: string | null = null;

	constructor(url: string, env: Env, fetchFn: typeof fetch = fetch) {
		let base: URL | null = null;
		try {
			base = new URL(url);
		} catch {
			// handled below
		}
		if (base && base.protocol !== 'http:' && base.protocol !== 'https:') base = null;
		if (!base) console.error('[lists] ENCORE_LISTS_URL is not an http(s) URL: outside lists are off');
		this.#base = base;
		this.#env = env;
		this.#fetch = fetchFn;
	}

	/** ENCORE_LISTS_TOKEN, else the file the service made on first boot. Read again after a 401: the service may have
	 *  made its file after core first looked, or an operator replaced it. */
	#bearer(): string | null {
		if (this.#token) return this.#token;
		const env = this.#env;
		const set = env.ENCORE_LISTS_TOKEN?.trim();
		if (set) return (this.#token = set);
		const file = env.ENCORE_LISTS_TOKEN_FILE?.trim();
		if (!file) return null;
		try {
			return (this.#token = readFileSync(file, 'utf8').trim() || null);
		} catch {
			return null;
		}
	}

	/** The service's answer, or null when it can't be asked (no URL, no token yet, down, timed out). */
	async #call(path: string, init: RequestInit = {}, timeoutMs = 10_000): Promise<Response | null> {
		const token = this.#bearer();
		if (!this.#base || !token) return null;
		try {
			const r = await this.#fetch(new URL(path, this.#base), {
				...init,
				headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${token}` },
				redirect: 'error',
				signal: AbortSignal.timeout(timeoutMs)
			});
			if (r.status === 401) this.#token = null;
			return r;
		} catch {
			return null;
		}
	}

	async #json(path: string): Promise<unknown> {
		const r = await this.#call(path);
		if (r?.status !== 200) return null;
		try {
			return await r.json();
		} catch {
			return null;
		}
	}

	async admin(): Promise<AdminListProvider[]> {
		const b = await this.#json('/v1/providers');
		return Array.isArray(b) ? (b as AdminListProvider[]) : [];
	}

	/** True when turned on or off, false for an id no provider has, `down` when the service didn't answer. */
	async setOn(id: string, on: boolean): Promise<boolean | 'down'> {
		const r = await this.#call(`/v1/providers/${encodeURIComponent(id)}`, {
			method: 'PUT',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ on })
		});
		if (r?.status === 204) return true;
		return r?.status === 404 ? false : 'down';
	}

	async browse(q: BrowseQuery & { provider?: string }): Promise<ListRef[]> {
		const p = new URLSearchParams({ limit: String(q.limit) });
		for (const k of ['provider', 'kind', 'region', 'tag'] as const) if (q[k]) p.set(k, q[k]);
		const b = await this.#json(`/v1/lists?${p}`);
		return Array.isArray(b) ? (b as ListRef[]) : [];
	}

	async options(): Promise<ListOptions> {
		const b = await this.#json('/v1/options');
		return isObject(b) && Array.isArray(b.kinds) && Array.isArray(b.providers)
			? (b as unknown as ListOptions)
			: NO_OPTIONS;
	}

	shelves(picked: ListShelves, limit: number): Promise<ListShelf[]> {
		return shelvesFrom((q) => this.browse(q), picked, limit);
	}

	/** One list and its tracks; null for no such list, `down` when neither the service nor its provider answered. A
	 *  provider can take a while, so this waits longer than the rest. */
	async list(id: string): Promise<{ list: ListRef; tracks: ExternalTrack[] } | null | 'down'> {
		const r = await this.#call(`/v1/lists/${encodeURIComponent(id)}`, {}, 20_000);
		if (r?.status === 404) return null;
		if (r?.status !== 200) return 'down';
		try {
			const b: unknown = await r.json();
			if (isObject(b) && isObject(b.list) && Array.isArray(b.tracks)) {
				const tracks = (b.tracks as (ExternalTrack & { position?: number })[]).map(({ position: _p, ...t }) => t);
				return { list: b.list as unknown as ListRef, tracks };
			}
		} catch {
			// an answer that isn't JSON is no answer
		}
		return 'down';
	}
}
