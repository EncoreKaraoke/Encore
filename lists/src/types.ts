// The provider-adapter interface for outside lists (#6103). One file in `providers/` per provider declares a
// `ProviderInfo` and two calls; the host (`host.ts`, core's `lists/service.ts`) owns requests, limits, caching,
// matching and attribution for every provider alike. See docs/SERVER.md#outside-lists.

/** The shapes a provider's lists come in. A `tag` or `chart` list may have no playlist object behind it. */
export type ListKind = 'editorial' | 'chart' | 'community' | 'generated' | 'tag';

export interface ListAttribution {
	/** The words a screen shows, e.g. "Deezer". */
	text: string;
	/** Where they link. */
	url: string;
	/** Each track must link to its own page on the provider (Last.fm's terms). */
	linkEachTrack: boolean;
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
		/** How long a fetched list may be kept, in memory. */
		listTtlSec: number;
		/** Whether anything of it may be written to disk. Nothing is in P1; the field gates #6104's disk tier. */
		persist: boolean;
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
