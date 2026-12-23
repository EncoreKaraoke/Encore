// Media resolver interface — the abstraction over search sources (local library, YouTube).
// A search hit is resolved to a Media record before it can be queued; it becomes playable only
// once a stems job has produced an instrumental.

import type { Media } from '../../contract';
import { parseTrackTitle } from './track-title';

export interface SearchResult {
	source: 'youtube' | 'local' | 'spotify';
	sourceRef: string; // local file key, or youtube video id
	title: string;
	artist?: string;
	durationSec: number;
	thumbnail?: string;
	/** Views as the source reported them. Display-only tiebreaker — see Media.viewCount. */
	viewCount?: number;
}

export interface MediaResolver {
	readonly kind: 'youtube' | 'local' | 'spotify';
	/** Search this source for a query; returns lightweight results (not yet persisted Media). */
	search(query: string, limit: number): Promise<SearchResult[]>;
}

/** Where a source's next unseen row is: the page token it sits on (null: the first page), and the rows of it sent. */
export interface PageAt {
	token: string | null;
	skip: number;
}

export interface Paged {
	hits: SearchResult[];
	/** Null once the source has nothing after these. */
	next: PageAt | null;
}

/** A source that pages by its own continuation tokens (YouTube Music), not by offset. */
export interface PagedResolver extends MediaResolver {
	from(query: string, start: PageAt, limit: number): Promise<Paged>;
}

/** Offset paging over a plain `search`: ask for the rows already sent plus `limit`, and drop the sent ones. A short
 *  answer means the source ran out. */
export async function offsetFrom(r: MediaResolver, query: string, start: PageAt, limit: number): Promise<Paged> {
	const got = await r.search(query, start.skip + limit);
	const more = got.length >= start.skip + limit;
	return { hits: got.slice(start.skip), next: more ? { token: null, skip: start.skip + limit } : null };
}

/** A result becomes a Media record (with a stable id) when first queued. */
export function resultToMedia(id: string, r: SearchResult): Media {
	// Parse the canonicals HERE, at the earliest point the raw title and uploader are both known — a
	// fresh search hit that skips this never gets a confident artist/title for the `fetch` job's
	// MusicBrainz lookup to search with, and declines silently. Gated on `confidence !== 'low'`, same
	// rule as namesOf (names.ts): a guessed title sent to a metadata/lyrics lookup returns
	// nothing, or another song's data — worse than a miss. An absent key is how a consumer learns to decline.
	const parsed = parseTrackTitle(r.title, r.artist);
	// Narrow on the VALUE: `low` must be excluded from the type too, so a future caller can't read a
	// low-confidence guess as trustworthy provenance.
	const confidence = parsed.confidence === 'low' ? undefined : parsed.confidence;
	// A LIBRARY file names itself: its tags, else its `Artist - Title` file name (`scanLibrary`). Its artist is the
	// song's, not an uploader's, so both are the lyric lookup's keys (#1423). `medium`, so a citation still outranks it.
	if (r.source === 'local' && r.artist) {
		return {
			id,
			source: r.source,
			sourceRef: r.sourceRef,
			title: r.title,
			artist: r.artist,
			artistCanonical: r.artist,
			titleCanonical: r.title,
			annotation: { source: 'file', confidence: 'medium' },
			durationSec: r.durationSec,
			stemStatus: 'none'
		};
	}
	return {
		id,
		source: r.source,
		sourceRef: r.sourceRef,
		title: r.title,
		artist: r.artist,
		artistCanonical: confidence && parsed.artist ? parsed.artist : undefined,
		// Only kept when it says something the primary doesn't — a credit identical to
		// artistCanonical would add a column with no signal.
		artistCredit:
			confidence && parsed.artistFull && parsed.artistFull !== parsed.artist ? parsed.artistFull : undefined,
		titleCanonical: confidence ? parsed.title : undefined,
		// Provenance only claimed when there's a canonical artist to stand behind — the parser can be
		// confident about TITLE alone, and recording `normalizer` then would overstate what's known.
		annotation: confidence && parsed.artist ? { source: 'normalizer', confidence } : undefined,
		durationSec: r.durationSec,
		thumbnail: r.thumbnail,
		viewCount: r.viewCount,
		stemStatus: 'none'
	};
}
