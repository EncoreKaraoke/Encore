// YouTube Music resolver backend: the keyless InnerTube song search, which lives with the lists service
// (`lists/src/ytmusic.ts`, #6104) because its lookups ask it too, and here the paging over it that online search
// adds. See that file for why a second YouTube search exists and what a hit is.

import type { PageAt, Paged, SearchResult } from './resolver';

export { innerTubeMusicPages, innerTubeMusicSearch } from '../../../../../lists/src/ytmusic';

/** One InnerTube page of songs (about 20 rows), and the token for the next. */
export interface MusicPage {
	hits: SearchResult[];
	next?: string;
}
export type MusicPages = (query: string, token?: string) => Promise<MusicPage>;

/** At most this many InnerTube pages for one page of ours, so a run of empty pages cannot spin. */
const PAGES_PER_ASK = 3;

/**
 * PURE over `pages`. Up to `limit` rows from `start` on, walking InnerTube's own pages, and where the next unseen row
 * is: an InnerTube page holds about 20 and ours 12, so a position is a page token plus the rows of it already sent.
 * `next` is null once the last page is used up.
 */
export async function musicFrom(pages: MusicPages, query: string, start: PageAt, limit: number): Promise<Paged> {
	const hits: SearchResult[] = [];
	let { token, skip } = start;
	for (let asked = 0; asked < PAGES_PER_ASK; asked++) {
		const page = await pages(query, token ?? undefined);
		const rest = page.hits.slice(skip);
		const taken = rest.slice(0, limit - hits.length);
		hits.push(...taken);
		if (taken.length < rest.length) return { hits, next: { token, skip: skip + taken.length } };
		if (!page.next) return { hits, next: null };
		token = page.next;
		skip = 0;
		if (hits.length >= limit) break;
	}
	return { hits, next: { token, skip } };
}
