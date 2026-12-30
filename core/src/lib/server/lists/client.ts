// Core's client of the lists service (#6104): the catalog's answers, asked over HTTP at ENCORE_LISTS_URL with the
// service's bearer token. A service that is down, unreachable or answers wrong reads as no outside lists: Discover
// leaves its outside shelves out and nothing else in the room changes. See docs/arch/06-lists.md.
import { readFileSync } from 'node:fs';
import type { AdminListProvider, ListOptions, ListRef, ListShelf, ListShelves } from '../../contract/lists';
import { shelvesFrom, type ListAnswer } from '../../../../../lists/src/catalog';
import type { MatchAnswer } from '../../../../../lists/src/lookups';
import type { BrowseQuery, ExternalTrack } from '../../../../../lists/src/types';

type Env = Record<string, string | undefined>;

const NO_OPTIONS: ListOptions = { kinds: [], byRegion: false, byTag: false, providers: [] };

const isObject = (b: unknown): b is Record<string, unknown> => !!b && typeof b === 'object' && !Array.isArray(b);

/** The most of an answer core reads: a provider's own reply is capped at 2 MB, and nothing the service sends is
 *  bigger than what it read. */
export const ANSWER_MAX = 2 * 1024 * 1024;

/** The answer's JSON, or null when it is longer than `max`, declared or read, or isn't JSON. */
async function jsonOf(r: Response, max = ANSWER_MAX): Promise<unknown> {
	if (Number(r.headers.get('content-length')) > max) return null;
	const reader = r.body?.getReader();
	if (!reader) return null;
	const parts: Uint8Array[] = [];
	let size = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > max) {
				void reader.cancel();
				return null;
			}
			parts.push(value);
		}
		return JSON.parse(Buffer.concat(parts).toString('utf8'));
	} catch {
		return null;
	}
}

/** A `matched` answer is only one whose hit core can make a song of: a YouTube id, a title and a length. */
function isAnswer(a: unknown): a is MatchAnswer {
	if (!isObject(a)) return false;
	if (a.state === 'miss' || a.state === 'pending') return true;
	const h = a.hit;
	return (
		a.state === 'matched' &&
		isObject(h) &&
		h.source === 'youtube' &&
		typeof h.sourceRef === 'string' &&
		/^[\w-]{1,64}$/.test(h.sourceRef) &&
		typeof h.title === 'string' &&
		typeof h.durationSec === 'number' &&
		(h.artist === undefined || typeof h.artist === 'string') &&
		(h.thumbnail === undefined || (typeof h.thumbnail === 'string' && h.thumbnail.startsWith('https://'))) &&
		(h.viewCount === undefined || typeof h.viewCount === 'number')
	);
}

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
		return r?.status === 200 ? jsonOf(r) : null;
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

	/** The service's answer for each track, in order (at most MATCH_MAX); null when it gave none. */
	async match(tracks: ExternalTrack[]): Promise<MatchAnswer[] | null> {
		const r = await this.#call('/v1/match', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				tracks: tracks.map((t) => ({
					title: t.title,
					artist: t.artist,
					...(t.durationSec ? { durationSec: t.durationSec } : {}),
					...(t.mbid ? { mbid: t.mbid } : {}),
					...(t.isrc ? { isrc: t.isrc } : {})
				}))
			})
		});
		if (r?.status !== 200) return null;
		const b = await jsonOf(r);
		const answers = isObject(b) && Array.isArray(b.answers) ? b.answers : null;
		return answers?.length === tracks.length && answers.every(isAnswer) ? answers : null;
	}

	/** One list and its tracks as the catalog answers it (`ListAnswer`): `stale` when the service sent its last good
	 *  copy, the seconds a provider holds off from its `429`, `down` when neither answered. A provider can take a while,
	 *  so this waits longer than the rest. */
	async list(id: string): Promise<ListAnswer> {
		const r = await this.#call(`/v1/lists/${encodeURIComponent(id)}`, {}, 20_000);
		if (r?.status === 404) return null;
		if (r?.status === 429) {
			const after = Number(r.headers.get('retry-after'));
			return { retryAfterSec: Number.isInteger(after) && after > 0 ? after : 30 };
		}
		if (r?.status !== 200) return 'down';
		// An answer that isn't JSON, or is past ANSWER_MAX, is no answer.
		const b = await jsonOf(r);
		if (isObject(b) && isObject(b.list) && Array.isArray(b.tracks)) {
			const tracks = (b.tracks as (ExternalTrack & { position?: number })[]).map(({ position: _p, ...t }) => t);
			return { list: b.list as unknown as ListRef, tracks, ...(b.stale === true ? { stale: true as const } : {}) };
		}
		return 'down';
	}
}
