// Outside lists on the wire (#6103): curated lists from other services, each track matched to a song the box can
// make, or shown as not found. See docs/SERVER.md#outside-lists.
import type { Song } from './state';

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
