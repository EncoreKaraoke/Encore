// Outside lists as the routes see them (#6103): which providers are on (a server-admin setting, every one off until
// an admin turns it on), their lists, and a list's tracks matched to songs. The lists service answers for the
// providers: over HTTP when ENCORE_LISTS_URL is set (`client.ts`), else its `Catalog` in process. This file matches
// the tracks to songs. See docs/SERVER.md#outside-lists.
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
import { Catalog } from '../../../../../lists/src/catalog';
import type { HostDeps } from '../../../../../lists/src/host';
import type { BrowseQuery, ExternalTrack, ListProvider } from '../../../../../lists/src/types';
import { ListsClient } from './client';
import { Matcher } from './matcher';
import { allProviders } from './registry';

/** What the service reads of the app: the catalog's view of songs, the settings row, the match cache and lookup. */
export type ListsDeps = CatalogDeps & Pick<EncoreApp, 'media' | 'settings' | 'trackMatches' | 'ytmusic'>;

export class ListsService {
	#app: ListsDeps;
	#catalog: Catalog;
	#matcher: Matcher;

	constructor(app: ListsDeps, providers: ListProvider[], host: HostDeps) {
		this.#app = app;
		this.#catalog = new Catalog(providers, {
			host,
			now: app.now,
			on: {
				read: () => app.settings.getListsOnColumn(),
				write: (json) => app.settings.setBanColumn('listsOn', json)
			}
		});
		this.#matcher = new Matcher(app, app.trackMatches);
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

	/** One list with its tracks matched for `viewer`; null for no such list (or its provider is off); `down` when the
	 *  provider didn't answer and nothing of it is kept. */
	async detail(id: string, viewer: string): Promise<ListDetail | null | 'down'> {
		return detailOf(this.#app, this.#matcher, await this.#catalog.list(id), viewer);
	}

	/** Resolves once no lookup is queued or running. */
	matched(): Promise<void> {
		return this.#matcher.idle();
	}
}

/** The same answers from the lists service over HTTP (ENCORE_LISTS_URL), every one async. Matching stays here. */
export class RemoteListsService {
	#app: ListsDeps;
	#client: ListsClient;
	#matcher: Matcher;

	constructor(app: ListsDeps, client: ListsClient) {
		this.#app = app;
		this.#client = client;
		this.#matcher = new Matcher(app, app.trackMatches);
	}

	admin = () => this.#client.admin();
	setOn = (id: string, on: boolean) => this.#client.setOn(id, on);
	browse = (q: BrowseQuery & { provider?: string }) => this.#client.browse(q);
	options = () => this.#client.options();
	shelves = (picked: ListShelves, limit: number) => this.#client.shelves(picked, limit);

	async detail(id: string, viewer: string): Promise<ListDetail | null | 'down'> {
		return detailOf(this.#app, this.#matcher, await this.#client.list(id), viewer);
	}

	matched(): Promise<void> {
		return this.#matcher.idle();
	}
}

/** A fetched list with its tracks matched for `viewer`. */
function detailOf(
	app: ListsDeps,
	matcher: Matcher,
	fetched: { list: ListRef; tracks: ExternalTrack[] } | null | 'down',
	viewer: string
): ListDetail | null | 'down' {
	if (!fetched || fetched === 'down') return fetched;
	// Only a song the box can make is a match: a Spotify row is metadata only.
	const library = libraryFor(app, viewer).filter((x) => x.source === 'youtube' || x.source === 'local');
	const tracks: ListTrack[] = fetched.tracks.map((t, position) => {
		const s = matcher.stateOf(library, t);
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
	return { list: fetched.list, tracks, matching: tracks.some((t) => t.state === 'pending') };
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
