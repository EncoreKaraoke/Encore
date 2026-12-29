// Outside lists on the wire (#6103): curated lists from other services, each track matched to a song the box can
// make, or shown as not found. See docs/SERVER.md#outside-lists.
import type { Song } from './state';

/** The shapes a provider's lists come in. A `tag` or `chart` list may have no playlist object behind it. */
export type ListKind = 'editorial' | 'chart' | 'community' | 'generated' | 'tag';

export const LIST_KINDS: readonly ListKind[] = ['editorial', 'chart', 'community', 'generated', 'tag'];
export const isListKind = (k: unknown): k is ListKind => LIST_KINDS.includes(k as ListKind);

/** The room's outside shelves, a party setting (`RoomSettings.listShelves`): which kinds of list, and which countries
 *  and tags, Discover shows. Open to everyone in the room. Only what a provider that is on can answer is shown, so a
 *  pick no provider serves today is kept and simply not shown (`ListOptions` says what is offered). */
export interface ListShelves {
	kinds: ListKind[];
	/** ISO 3166-1 alpha-2, upper case. */
	regions: string[];
	tags: string[];
}

export const DEFAULT_LIST_SHELVES: ListShelves = { kinds: ['editorial', 'chart'], regions: [], tags: [] };
const MAX_REGIONS = 6;
const MAX_TAGS = 8;
const MAX_TAG_LENGTH = 40;

const uniqueOf = (v: unknown, max: number, each: (x: unknown) => boolean): boolean =>
	Array.isArray(v) && v.length <= max && new Set(v).size === v.length && v.every(each);
const isTag = (x: unknown): boolean =>
	typeof x === 'string' && x.length >= 1 && x.length <= MAX_TAG_LENGTH && x === x.trim() && !/\p{Cc}/u.test(x);

/** Exactly `kinds`, `regions` and `tags`, each without repeats: up to 6 countries and 8 tags of 1-40 characters. */
export function isListShelves(v: unknown): v is ListShelves {
	if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
	if (Object.keys(v).sort().join(',') !== 'kinds,regions,tags') return false;
	const s = v as Record<string, unknown>;
	return (
		uniqueOf(s.kinds, LIST_KINDS.length, isListKind) &&
		uniqueOf(s.regions, MAX_REGIONS, (x) => typeof x === 'string' && /^[A-Z]{2}$/.test(x)) &&
		uniqueOf(s.tags, MAX_TAGS, isTag)
	);
}

/** `GET /api/lists/options`: what the providers that are on can make, the only choices the party setting offers. */
export interface ListOptions {
	kinds: ListKind[];
	byRegion: boolean;
	byTag: boolean;
	providers: { id: string; name: string; kinds: ListKind[]; byRegion: boolean; byTag: boolean }[];
}

/** One of `GET /api/lists/shelves`'s shelves: a kind, country or tag the room picked, and its lists. */
export interface ListShelf {
	by: 'kind' | 'region' | 'tag';
	value: string;
	lists: ListRef[];
}

export interface ListAttribution {
	/** The words a screen shows, e.g. "Deezer". */
	text: string;
	/** Where they link. */
	url: string;
	/** Each track must link to its own page on the provider (Last.fm's terms). */
	linkEachTrack: boolean;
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

/** A track as the list has it, and what the box made of it. `matched` carries the song; `miss` can't be added;
 *  `pending` is still being looked up. */
export interface ListTrack {
	position: number;
	title: string;
	artist: string;
	durationSec?: number;
	sourceUrl: string;
	state: 'matched' | 'miss' | 'pending';
	song?: Song;
}

export interface ListDetail {
	list: ListRef;
	tracks: ListTrack[];
	/** True while some tracks are still `pending`: ask again. */
	matching: boolean;
}

/** `GET /api/admin/lists`: every provider the box knows, off until an admin turns it on. */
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
