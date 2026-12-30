// The provider-adapter interface for outside lists (#6103), and the lists the service answers with (#6104). One file
// in `providers/` per provider declares a `ProviderInfo` and two calls; the host (`host.ts`, `catalog.ts`) owns
// requests, limits, caching and attribution for every provider alike. See docs/SERVER.md#outside-lists.

/** The shapes a provider's lists come in. A `tag` or `chart` list may have no playlist object behind it. */
export type ListKind = 'editorial' | 'chart' | 'community' | 'generated' | 'tag';

export const LIST_KINDS: readonly ListKind[] = ['editorial', 'chart', 'community', 'generated', 'tag'];

export interface ListAttribution {
	/** The words a screen shows, e.g. "Deezer". */
	text: string;
	/** Where they link. */
	url: string;
	/** Each track must link to its own page on the provider (Last.fm's terms). */
	linkEachTrack: boolean;
}

/** The room's outside shelves, a party setting (`RoomSettings.listShelves`): which kinds of list, and which countries
 *  and tags, Discover shows. Open to everyone in the room. Only what a provider that is on can answer is shown, so a
 *  pick no provider serves today is kept and simply not shown (`ListOptions` says what is offered). */
export interface ListShelves {
	kinds: ListKind[];
	/** ISO 3166-1 alpha-2, upper case. */
	regions: string[];
	tags: string[];
}

/** What the providers that are on can make, the only choices the party setting offers. */
export interface ListOptions {
	kinds: ListKind[];
	byRegion: boolean;
	byTag: boolean;
	providers: { id: string; name: string; kinds: ListKind[]; byRegion: boolean; byTag: boolean }[];
}

/** One shelf: a kind, country or tag the room picked, and its lists. */
export interface ListShelf {
	by: 'kind' | 'region' | 'tag';
	value: string;
	lists: ListRef[];
}

/** One list: a real playlist (`deezer:playlist:1234`) or a virtual one (`lastfm:tag:k-pop`). */
export interface ListRef {
	/** `<provider>:<kind or 'playlist'>:<key>`; the provider part says which adapter reads it. */
	id: string;
	provider: string;
	kind: ListKind;
	title: string;
	region?: string;
	tag?: string;
	/** The provider's own art URL, left out where its terms forbid images. */
	art?: string;
	sourceUrl: string;
	trackCount?: number;
	attribution: ListAttribution;
}

/** Every provider the service knows, off until an admin turns it on. */
export interface AdminListProvider {
	id: string;
	name: string;
	on: boolean;
	kinds: ListKind[];
	/** Whether its key is set in the environment. Never the key itself. */
	keySet: boolean;
	keyRequired: boolean;
	/** The env names its key is read from, for the admin to set. */
	keyEnv: string[];
	termsUrl: string;
	/** The last refusal or failure, in a word ('rate_limited', 'down', 'no_key'), else absent. */
	health?: string;
}

export interface ProviderInfo {
	id: string;
	name: string;
	/** The only hosts `ctx.get` may reach for this provider, https only. */
	hosts: string[];
	capabilities: {
		kinds: ListKind[];
		/** Can make a virtual list from any tag. */
		byTag: boolean;
		/** Can make a virtual list for a country (ISO 3166-1 alpha-2). */
		byRegion: boolean;
		/** What its tracks carry, for the matcher. */
		trackIds: ('isrc' | 'mbid' | 'duration')[];
	};
	auth: {
		kind: 'none' | 'apiKey' | 'userToken';
		/** The env names `ctx.key` may read. Keys live in env only. */
		env: string[];
		/** Without the key the provider is not called at all. */
		required: boolean;
		/** What an optional key adds. */
		unlocks?: ListKind[];
	};
	/** From the provider's own docs, cited in the adapter. Unset means not published: the host backs off on refusal. */
	limits: { perSecond?: number; perMonth?: number };
	/** From the provider's own terms, cited in the adapter. */
	terms: {
		/** How long a fetched list is fresh. */
		listTtlSec: number;
		/** Whether anything of it may be written to disk: the service then keeps its lists across restarts. */
		persist: boolean;
		/** With `persist`: how long past `listTtlSec` its last good copy may still be served, marked stale, while the
		 *  provider can't answer. Unset: never. */
		staleSec?: number;
		/** A cap on everything kept for this provider. */
		maxCacheBytes?: number;
		/** Whether its artwork may be shown. */
		images: boolean;
		attribution: ListAttribution;
		termsUrl: string;
	};
}

export interface BrowseQuery {
	kind?: ListKind;
	region?: string;
	tag?: string;
	limit: number;
}

/** A list as an adapter sees it: `key` is its own part of the id, after `<provider>:`. */
export interface ProviderList {
	key: string;
	kind: ListKind;
	title: string;
	region?: string;
	tag?: string;
	art?: string;
	sourceUrl: string;
	trackCount?: number;
}

export interface ExternalTrack {
	title: string;
	artist: string;
	durationSec?: number;
	isrc?: string;
	mbid?: string;
	/** The provider's own page for the track. */
	sourceUrl: string;
}

/** What the host hands an adapter. An adapter never calls `fetch` itself. */
export interface ProviderCtx {
	/** A rate-limited, budget-counted, timed-out GET of JSON from one of `info.hosts`. Throws `ProviderError`. */
	get(url: string, headers?: Record<string, string>): Promise<unknown>;
	/** A key from env, for a name in `info.auth.env`; undefined when unset. */
	key(name: string): string | undefined;
}

export interface ListProvider {
	info: ProviderInfo;
	/** The lists it offers for a query; [] when it has none of that kind. */
	browse(q: BrowseQuery, ctx: ProviderCtx): Promise<ProviderList[]>;
	/** One list's tracks, in order; null when `key` names no list it serves. */
	tracks(key: string, ctx: ProviderCtx): Promise<{ list: ProviderList; tracks: ExternalTrack[] } | null>;
}

/** Why a provider didn't answer: `rate_limited` backs off, `down` and `refused` fail this call only. */
export class ProviderError extends Error {
	/** Set once the host has counted it (health, backoff, log), so it is never counted twice. */
	noted = false;
	constructor(
		readonly why: 'rate_limited' | 'down' | 'refused' | 'no_key',
		readonly retryAfterSec?: number
	) {
		super(why);
	}
}
