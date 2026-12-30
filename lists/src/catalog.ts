// Outside lists as their providers have them (#6103, #6104): which providers are on (every one off until an admin
// turns it on), their lists, and one list's tracks, unmatched. The providers only parse; this file and `host.ts` do
// the rest for all of them. Core matches the tracks (its `lists/service.ts`). See docs/SERVER.md#outside-lists.
import type { JsonFile } from './files';
import { ProviderHost, TermsCache, type HostDeps } from './host';
import {
	LIST_KINDS,
	ProviderError,
	type AdminListProvider,
	type BrowseQuery,
	type ExternalTrack,
	type ListOptions,
	type ListProvider,
	type ListRef,
	type ListShelf,
	type ListShelves,
	type ProviderList
} from './types';

/** Where the ids that are on are kept, as a JSON array (null: none on). Core's settings row, or the service's file. */
export interface OnStore {
	read(): string | null;
	write(json: string): void;
}

export interface CatalogDeps {
	host: HostDeps;
	now: () => number;
	on: OnStore;
	/** The service's files: the persist providers' lists and the month counts. Unset (core in process): memory only. */
	files?: { cache: JsonFile; budget: JsonFile };
}

/** One list's answer: the list (`stale` when it is the last good copy of a provider that can't answer now), null for
 *  no such list or its provider off, `down`, or the seconds until a provider that is holding off answers again. */
export type ListAnswer =
	{ list: ListRef; tracks: ExternalTrack[]; stale?: true } | null | 'down' | { retryAfterSec: number };

/** `<provider>:<key>`, as a phone sends it back. */
const LIST_ID = /^([a-z][a-z0-9-]{1,23}):(.{1,80})$/s;

type Fetched = { list: ProviderList; tracks: ExternalTrack[] };

/** Discover's outside shelves for the room's pick, in its order: each kind, country and tag `browse` answers, holding
 *  only lists of that kind, country or tag. A pick nobody answers, or an empty shelf, is left out. Core builds them
 *  the same way from the service's `/v1/lists`. */
export async function shelvesFrom(
	browse: (q: BrowseQuery) => Promise<ListRef[]>,
	picked: ListShelves,
	limit: number
): Promise<ListShelf[]> {
	type Ask = [ListShelf['by'], string, Omit<BrowseQuery, 'limit'>];
	const asks: Ask[] = [
		...picked.kinds.map((kind): Ask => ['kind', kind, { kind }]),
		...picked.regions.map((region): Ask => ['region', region, { region }]),
		...picked.tags.map((tag): Ask => ['tag', tag, { tag }])
	];
	const each = await Promise.all(
		asks.map(async ([by, value, q]) => ({
			by,
			value,
			lists: (await browse({ ...q, limit })).filter((r) => r[by] === value)
		}))
	);
	return each.filter((s) => s.lists.length > 0);
}

export class Catalog {
	#providers: ListProvider[];
	#host: ProviderHost;
	#on: OnStore;
	/** Lists (`l:` keys) and browse answers (`b:` keys) in one cache, so a provider's byte cap covers both. */
	#cache: TermsCache<Fetched | ProviderList[]>;

	constructor(providers: ListProvider[], deps: CatalogDeps) {
		this.#providers = providers;
		this.#host = new ProviderHost(deps.host, deps.files?.budget);
		this.#on = deps.on;
		this.#cache = new TermsCache(deps.now, deps.files?.cache);
		this.#cache.prune(providers.map((p) => p.info));
	}

	#onIds(): Set<string> {
		try {
			const parsed: unknown = JSON.parse(this.#on.read() ?? '[]');
			return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
		} catch {
			return new Set();
		}
	}

	/** On, and holding its key when it needs one. */
	#usable(p: ListProvider): boolean {
		return this.#onIds().has(p.info.id) && (!p.info.auth.required || this.#host.keySet(p.info));
	}

	admin(): AdminListProvider[] {
		const on = this.#onIds();
		return this.#providers.map(({ info }) => {
			const keySet = this.#host.keySet(info);
			const health = info.auth.required && !keySet ? 'no_key' : this.#host.health(info.id);
			return {
				id: info.id,
				name: info.name,
				on: on.has(info.id),
				kinds: [...info.capabilities.kinds],
				keySet,
				keyRequired: info.auth.required,
				keyEnv: [...info.auth.env],
				termsUrl: info.terms.termsUrl,
				...(health ? { health } : {})
			};
		});
	}

	/** Turns one provider on or off; false for an id no provider has. Off keeps nothing of it. */
	setOn(id: string, on: boolean): boolean {
		if (!this.#providers.some((p) => p.info.id === id)) return false;
		const ids = this.#onIds();
		if (on) ids.add(id);
		else {
			ids.delete(id);
			this.#cache.drop(id);
		}
		this.#on.write(JSON.stringify([...ids].sort()));
		return true;
	}

	#ref(p: ListProvider, l: ProviderList): ListRef {
		const { info } = p;
		return {
			id: `${info.id}:${l.key}`,
			provider: info.id,
			kind: l.kind,
			title: l.title,
			...(l.region ? { region: l.region } : {}),
			...(l.tag ? { tag: l.tag } : {}),
			// A provider whose terms exclude artwork never has any sent.
			...(l.art && info.terms.images ? { art: l.art } : {}),
			sourceUrl: l.sourceUrl,
			...(l.trackCount !== undefined ? { trackCount: l.trackCount } : {}),
			attribution: { ...info.terms.attribution }
		};
	}

	/** Whether `p` can answer `q` at all: a country or tag asks only a provider that makes lists by them. */
	#answers(p: ListProvider, q: BrowseQuery & { provider?: string }): boolean {
		const can = p.info.capabilities;
		return (
			(!q.provider || q.provider === p.info.id) &&
			(!q.kind || can.kinds.includes(q.kind)) &&
			(!q.region || can.byRegion) &&
			(!q.tag || can.byTag)
		);
	}

	/** Every usable provider's lists for a query, or one provider's. A provider that fails is left out, not fatal. */
	async browse(q: BrowseQuery & { provider?: string }): Promise<ListRef[]> {
		const asked = this.#providers.filter((p) => this.#usable(p) && this.#answers(p, q));
		const each = await Promise.all(
			asked.map(async (p) => {
				const key = `b:${JSON.stringify([q.kind ?? '', q.region ?? '', q.tag ?? '', q.limit])}`;
				let lists = this.#cache.get(p.info, key) as ProviderList[] | undefined;
				if (!lists) {
					try {
						lists = await p.browse(q, this.#host.ctx(p.info));
					} catch (err) {
						if (err instanceof ProviderError) this.#host.record(p.info, err);
						else console.error(`[lists] ${p.info.id}: browse failed`);
						// Its last good answer where the terms allow one stale, else it is left out.
						const old = (this.#cache.stale(p.info, key) as ProviderList[] | undefined) ?? [];
						return old.map((l) => this.#ref(p, l));
					}
					this.#cache.set(p.info, key, lists);
				}
				return lists.map((l) => this.#ref(p, l));
			})
		);
		return each.flat();
	}

	/** What the usable providers can make, read off their `ProviderInfo`: the party setting offers only these. A kind
	 *  an optional key unlocks (ListenBrainz's tags) counts only with that key set. */
	options(): ListOptions {
		const providers = this.#providers
			.filter((p) => this.#usable(p))
			.map(({ info }) => {
				const c = info.capabilities;
				const locked = this.#host.keySet(info) ? [] : (info.auth.unlocks ?? []);
				return {
					id: info.id,
					name: info.name,
					kinds: c.kinds.filter((k) => !locked.includes(k)),
					byRegion: c.byRegion,
					byTag: c.byTag && !locked.includes('tag')
				};
			});
		return {
			kinds: LIST_KINDS.filter((k) => providers.some((p) => p.kinds.includes(k))),
			byRegion: providers.some((p) => p.byRegion),
			byTag: providers.some((p) => p.byTag),
			providers
		};
	}

	/** Discover's outside shelves from the usable providers (`shelvesFrom`). */
	shelves(picked: ListShelves, limit: number): Promise<ListShelf[]> {
		return shelvesFrom((q) => this.browse(q), picked, limit);
	}

	/** One list and its tracks as the provider has them (`ListAnswer`). A provider that can't answer gives its last good
	 *  copy, marked stale, where its terms allow one; else `down`, or how long it is holding off. */
	async list(id: string): Promise<ListAnswer> {
		const m = LIST_ID.exec(id);
		const p = m && this.#providers.find((x) => x.info.id === m[1]);
		if (!m || !p || !this.#usable(p)) return null;
		const key = `l:${m[2]}`;
		let fetched = this.#cache.get(p.info, key) as Fetched | undefined;
		if (!fetched) {
			try {
				fetched = (await p.tracks(m[2]!, this.#host.ctx(p.info))) ?? undefined;
			} catch (err) {
				if (err instanceof ProviderError) this.#host.record(p.info, err);
				else console.error(`[lists] ${p.info.id}: tracks failed`);
				if (err instanceof ProviderError && err.why === 'refused') return null;
				const old = this.#cache.stale(p.info, key) as Fetched | undefined;
				if (old) return { list: this.#ref(p, old.list), tracks: old.tracks, stale: true };
				if (err instanceof ProviderError && err.why === 'rate_limited')
					return { retryAfterSec: Math.max(1, err.retryAfterSec ?? 30) };
				return 'down';
			}
			if (!fetched) return null;
			this.#cache.set(p.info, key, fetched);
		}
		return { list: this.#ref(p, fetched.list), tracks: fetched.tracks };
	}
}
