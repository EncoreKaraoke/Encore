// Outside lists as the routes see them (#6103): which providers are on (a server-admin setting, every one off until
// an admin turns it on), their lists, and a list's tracks matched to songs. The providers only parse; this file and
// `host.ts` do the rest for all of them. See docs/SERVER.md#outside-lists.
import type { AdminListProvider, ListDetail, ListKind, ListRef, ListTrack } from '../../contract/lists';
import type { EncoreApp } from '../app';
import { perApp } from '../per-app';
import { libraryFor, songIn, type CatalogDeps } from '../songs/catalog';
import { ProviderHost, TermsCache, type HostDeps } from './host';
import { Matcher } from './matcher';
import { allProviders } from './registry';
import { TrackMatches } from './track-matches-repository';
import { ProviderError, type BrowseQuery, type ExternalTrack, type ListProvider, type ProviderList } from './types';

/** What the service reads of the app: the catalog's view of songs, and the settings row, database and lookup. */
export type ListsDeps = CatalogDeps & Pick<EncoreApp, 'db' | 'media' | 'settings' | 'ytmusic'>;

const KINDS: readonly ListKind[] = ['editorial', 'chart', 'community', 'generated', 'tag'];
export const isKind = (k: unknown): k is ListKind => KINDS.includes(k as ListKind);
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
		this.#matcher = new Matcher(app, new TrackMatches(app.db));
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

	/** Every usable provider's lists for a query, or one provider's. A provider that fails is left out, not fatal. */
	async browse(q: BrowseQuery & { provider?: string }): Promise<ListRef[]> {
		const asked = this.#providers.filter((p) => this.#usable(p) && (!q.provider || q.provider === p.info.id));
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
