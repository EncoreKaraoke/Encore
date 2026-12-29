// Outside lists as the routes see them (#6103): which providers are on (a server-admin setting, every one off until
// an admin turns it on), their lists, and a list's tracks matched to songs. The providers only parse; this file and
// `host.ts` do the rest for all of them. See docs/SERVER.md#outside-lists.
import {
	LIST_KINDS,
	type AdminListProvider,
	type ListDetail,
	type ListOptions,
	type ListRef,
	type ListShelf,
	type ListShelves,
	type ListTrack
} from '../../contract/lists';
import type { EncoreApp } from '../app';
import { perApp } from '../per-app';
import { libraryFor, songIn, type CatalogDeps } from '../songs/catalog';
import { ProviderHost, TermsCache, type HostDeps } from '../../../../../lists/src/host';
import {
	ProviderError,
	type BrowseQuery,
	type ExternalTrack,
	type ListProvider,
	type ProviderList
} from '../../../../../lists/src/types';
import { Matcher } from './matcher';
import { allProviders } from './registry';

/** What the service reads of the app: the catalog's view of songs, the settings row, the match cache and lookup. */
export type ListsDeps = CatalogDeps & Pick<EncoreApp, 'media' | 'settings' | 'trackMatches' | 'ytmusic'>;

/** `<provider>:<key>`, as a phone sends it back. */
const LIST_ID = /^([a-z][a-z0-9-]{1,23}):(.{1,80})$/s;

type Fetched = { list: ProviderList; tracks: ExternalTrack[] };

export class ListsService {
	#app: ListsDeps;
	#providers: ListProvider[];
	#host: ProviderHost;
	/** Lists (`l:` keys) and browse answers (`b:` keys) in one cache, so a provider's byte cap covers both. */
	#cache: TermsCache<Fetched | ProviderList[]>;
	#matcher: Matcher;

	constructor(app: ListsDeps, providers: ListProvider[], host: HostDeps) {
		this.#app = app;
		this.#providers = providers;
		this.#host = new ProviderHost(host);
		this.#cache = new TermsCache(app.now);
		this.#matcher = new Matcher(app, app.trackMatches);
	}

	#onIds(): Set<string> {
		try {
			const parsed: unknown = JSON.parse(this.#app.settings.getListsOnColumn() ?? '[]');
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
		this.#app.settings.setBanColumn('listsOn', JSON.stringify([...ids].sort()));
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
						return [];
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

	/** Discover's outside shelves for the room's pick, in its order: each kind, country and tag a usable provider
	 *  answers, holding only lists of that kind, country or tag. A pick nobody answers, or an empty shelf, is left out. */
	async shelves(picked: ListShelves, limit: number): Promise<ListShelf[]> {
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
				lists: (await this.browse({ ...q, limit })).filter((r) => r[by] === value)
			}))
		);
		return each.filter((s) => s.lists.length > 0);
	}

	/** One list with its tracks matched for `viewer`; null for no such list (or its provider is off); `down` when the
	 *  provider didn't answer and nothing of it is kept. */
	async detail(id: string, viewer: string): Promise<ListDetail | null | 'down'> {
		const m = LIST_ID.exec(id);
		const p = m && this.#providers.find((x) => x.info.id === m[1]);
		if (!m || !p || !this.#usable(p)) return null;
		let fetched = this.#cache.get(p.info, `l:${m[2]}`) as Fetched | undefined;
		if (!fetched) {
			try {
				fetched = (await p.tracks(m[2]!, this.#host.ctx(p.info))) ?? undefined;
			} catch (err) {
				if (err instanceof ProviderError) {
					this.#host.record(p.info, err);
					return err.why === 'refused' ? null : 'down';
				}
				console.error(`[lists] ${p.info.id}: tracks failed`);
				return 'down';
			}
			if (!fetched) return null;
			this.#cache.set(p.info, `l:${m[2]}`, fetched);
		}
		// Only a song the box can make is a match: a Spotify row is metadata only.
		const library = libraryFor(this.#app, viewer).filter((x) => x.source === 'youtube' || x.source === 'local');
		const tracks: ListTrack[] = fetched.tracks.map((t, position) => {
			const s = this.#matcher.stateOf(library, t);
			return {
				position,
				title: t.title,
				artist: t.artist,
				...(t.durationSec ? { durationSec: t.durationSec } : {}),
				sourceUrl: t.sourceUrl,
				state: s.state,
				...(s.state === 'matched' ? { song: songIn(this.#app, s.media) } : {})
			};
		});
		return { list: this.#ref(p, fetched.list), tracks, matching: tracks.some((t) => t.state === 'pending') };
	}

	/** Resolves once no lookup is queued or running. */
	matched(): Promise<void> {
		return this.#matcher.idle();
	}
}

const live: HostDeps = {
	fetch: (url, init) => fetch(url, init),
	now: Date.now,
	env: process.env,
	sleep: (ms) => new Promise((r) => setTimeout(r, ms))
};

const slot = perApp<{ service?: ListsService }>('lists.service', () => ({}));

/** The app's lists service, built on first use with every provider in `providers/` (a test passes its own). */
export function listsOf(
	app: ListsDeps,
	providers: () => ListProvider[] = allProviders,
	host: HostDeps = live
): ListsService {
	const s = slot(app);
	return (s.service ??= new ListsService(app, providers(), host));
}
