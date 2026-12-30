// Outside lists on the wire (#6103): curated lists from other services, each track matched to a song the box can
// make, or shown as not found. See docs/SERVER.md#outside-lists.
import type {
	AdminListProvider,
	ListAttribution,
	ListKind,
	ListOptions,
	ListRef,
	ListShelf,
	ListShelves
} from '../../../../lists/src/types';
import type { Song } from './state';

// The lists service's own wire types (#6104), the one place they are declared. What a track became is core's.
export type { AdminListProvider, ListAttribution, ListKind, ListOptions, ListRef, ListShelf, ListShelves };

/** The lists service's `LIST_KINDS`, in its order (`service.test.ts` holds them equal): types only cross from
 *  `lists/`, so the contract, which the client and the TV import, needs nothing outside core at run time. */
export const LIST_KINDS: readonly ListKind[] = ['editorial', 'chart', 'community', 'generated', 'tag'];

export const isListKind = (k: unknown): k is ListKind => LIST_KINDS.includes(k as ListKind);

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
	/** The provider's last good copy, served while it can't answer (only where its terms allow keeping one). */
	stale?: true;
}
