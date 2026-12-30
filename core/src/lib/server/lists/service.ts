// Outside lists as the routes see them (#6103): which providers are on (a server-admin setting, every one off until
// an admin turns it on), their lists, and a list's tracks matched to songs. The lists service answers for the
// providers and looks the tracks up: over HTTP when ENCORE_LISTS_URL is set (`client.ts`), else its `Catalog` and
// `Lookups` in process. The library check and the songs a match makes are core's (`matcher.ts`). See
// docs/SERVER.md#outside-lists.
import type {
	AdminListProvider,
	ListDetail,
	ListOptions,
	ListRef,
	ListShelf,
	ListShelves,
	ListTrack
} from '../../contract/lists';
import type { EncoreApp } from '../app';
import { perApp } from '../per-app';
import { libraryFor, songIn, type CatalogDeps } from '../songs/catalog';
import { Catalog, type ListAnswer } from '../../../../../lists/src/catalog';
import type { HostDeps } from '../../../../../lists/src/host';
import { Lookups, memoryStore, type MatchStore } from '../../../../../lists/src/lookups';
import type { BrowseQuery, ListProvider } from '../../../../../lists/src/types';
import { ListsClient } from './client';
import { matchAll, type AskMatches } from './matcher';
import { allProviders } from './registry';

/** One list matched (`stale` when it is the provider's last good copy), null for no such list or its provider off,
 *  `down` when the provider didn't answer and nothing of it is kept, or the seconds until a provider holding off
 *  answers again. */
export type ListDetailAnswer = ListDetail | null | 'down' | { retryAfterSec: number };

/** What the service reads of the app: the catalog's view of songs, the settings row, and the song search. */
export type ListsDeps = CatalogDeps & Pick<EncoreApp, 'media' | 'settings' | 'ytmusic'>;

export class ListsService {
	#app: ListsDeps;
	#catalog: Catalog;
	#lookups: Lookups;

	/** In process the lookups ask core's own YouTube Music resolver, and keep their answers in memory only. */
	constructor(app: ListsDeps, providers: ListProvider[], host: HostDeps, store: MatchStore = memoryStore()) {
		this.#app = app;
		this.#catalog = new Catalog(providers, {
			host,
			now: app.now,
			on: {
				read: () => app.settings.getListsOnColumn(),
				write: (json) => app.settings.setBanColumn('listsOn', json)
			}
		});
		this.#lookups = new Lookups({ search: (q, limit) => app.ytmusic.search(q, limit), now: app.now, store });
	}

	admin(): AdminListProvider[] {
		return this.#catalog.admin();
	}

	/** Turns one provider on or off; false for an id no provider has. Off keeps nothing of it. */
	setOn(id: string, on: boolean): boolean {
		return this.#catalog.setOn(id, on);
	}

	browse(q: BrowseQuery & { provider?: string }): Promise<ListRef[]> {
		return this.#catalog.browse(q);
	}

	options(): ListOptions {
		return this.#catalog.options();
	}

	shelves(picked: ListShelves, limit: number): Promise<ListShelf[]> {
		return this.#catalog.shelves(picked, limit);
	}

	/** One list with its tracks matched for `viewer` (`ListDetailAnswer`). */
	async detail(id: string, viewer: string): Promise<ListDetailAnswer> {
		const ask: AskMatches = async (tracks) => tracks.map((t) => this.#lookups.answer(t));
		return detailOf(this.#app, ask, await this.#catalog.list(id), viewer);
	}

	/** Resolves once no lookup is queued or running. */
	matched(): Promise<void> {
		return this.#lookups.idle();
	}
}

/** The same answers from the lists service over HTTP (ENCORE_LISTS_URL), every one async. */
export class RemoteListsService {
	#app: ListsDeps;
	#client: ListsClient;

	constructor(app: ListsDeps, client: ListsClient) {
		this.#app = app;
		this.#client = client;
	}

	admin = () => this.#client.admin();
	setOn = (id: string, on: boolean) => this.#client.setOn(id, on);
	browse = (q: BrowseQuery & { provider?: string }) => this.#client.browse(q);
	options = () => this.#client.options();
	shelves = (picked: ListShelves, limit: number) => this.#client.shelves(picked, limit);

	async detail(id: string, viewer: string): Promise<ListDetailAnswer> {
		return detailOf(this.#app, (tracks) => this.#client.match(tracks), await this.#client.list(id), viewer);
	}

	/** The lookups run in the service: nothing here to wait for. */
	matched(): Promise<void> {
		return Promise.resolve();
	}
}

/** A fetched list with its tracks matched for `viewer`. */
async function detailOf(
	app: ListsDeps,
	ask: AskMatches,
	fetched: ListAnswer,
	viewer: string
): Promise<ListDetailAnswer> {
	if (!fetched || fetched === 'down' || 'retryAfterSec' in fetched) return fetched;
	// Only a song the box can make is a match: a Spotify row is metadata only.
	const library = libraryFor(app, viewer).filter((x) => x.source === 'youtube' || x.source === 'local');
	const states = await matchAll(app, library, fetched.tracks, ask);
	const tracks: ListTrack[] = fetched.tracks.map((t, position) => {
		const s = states[position]!;
		return {
			position,
			title: t.title,
			artist: t.artist,
			...(t.durationSec ? { durationSec: t.durationSec } : {}),
			sourceUrl: t.sourceUrl,
			state: s.state,
			...(s.state === 'matched' ? { song: songIn(app, s.media) } : {})
		};
	});
	return {
		list: fetched.list,
		tracks,
		matching: tracks.some((t) => t.state === 'pending'),
		...(fetched.stale ? { stale: true as const } : {})
	};
}

const live: HostDeps = {
	fetch: (url, init) => fetch(url, init),
	now: Date.now,
	env: process.env,
	sleep: (ms) => new Promise((r) => setTimeout(r, ms))
};

const slot = perApp<{ service?: ListsService | RemoteListsService }>('lists.service', () => ({}));

/** The app's lists, built on first use: the lists service at ENCORE_LISTS_URL when it is set (compose and dev.sh set
 *  it), else the catalog in process with every provider in `providers/` (a test passes its own). */
export function listsOf(
	app: ListsDeps,
	providers: () => ListProvider[] = allProviders,
	host: HostDeps = live,
	env: Record<string, string | undefined> = process.env
): ListsService | RemoteListsService {
	const s = slot(app);
	const url = env.ENCORE_LISTS_URL?.trim();
	return (s.service ??= url
		? new RemoteListsService(app, new ListsClient(url, env))
		: new ListsService(app, providers(), host));
}
