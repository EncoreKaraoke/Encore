// NEW-04 (ENC-NGBE-001): online search pages. YouTube Music walks its own continuation pages, the other sources page
// by offset, and the cursor that carries both is checked as untrusted input.
import { test, expect } from 'bun:test';
import { offsetFrom, type MediaResolver, type SearchResult } from '$lib/server/media/resolver';
import { musicFrom, type MusicPages } from '$lib/server/media/ytmusic';
import { parseContinuation } from '$lists/src/ytmusic';
import { YouTubeResolver } from '$lib/server/media/youtube';
import { decodeCursor, encodeCursor, ONLINE_PAGES } from '$lib/server/media/online-search';

const hit = (n: number): SearchResult => ({
	source: 'youtube',
	sourceRef: `v${n}`,
	title: `Song ${n}`,
	durationSec: 200
});
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => hit(from + i));

/** InnerTube as measured: about 20 rows a page, each page's token naming the next, `pages` pages in all. */
function innerTube(pages: number, perPage = 20): { pages: MusicPages; asked: (string | undefined)[] } {
	const asked: (string | undefined)[] = [];
	return {
		asked,
		pages: async (_q, token) => {
			asked.push(token);
			const n = token ? Number(token.slice(1)) : 0;
			return { hits: range(n * perPage, (n + 1) * perPage), ...(n + 1 < pages ? { next: `p${n + 1}` } : {}) };
		}
	};
}

test('AT-BE-01: YouTube Music pages of 12 run on across its own pages of 20, with no repeat and no gap', async () => {
	const yt = innerTube(2);
	const seen: string[] = [];
	let at: Parameters<typeof musicFrom>[2] | null = { token: null, skip: 0 };
	const sizes: number[] = [];
	while (at) {
		const page = await musicFrom(yt.pages, 'queen', at, 12);
		sizes.push(page.hits.length);
		seen.push(...page.hits.map((h) => h.sourceRef));
		at = page.next;
	}
	expect(sizes).toEqual([12, 12, 12, 4]);
	expect(seen).toEqual(range(0, 40).map((h) => h.sourceRef));
	expect(yt.asked).toEqual([undefined, undefined, 'p1', 'p1', 'p1']);
});

test('musicFrom stops at the last page with no next, and never walks more than 3 pages for one ask', async () => {
	const empty = innerTube(10, 0);
	const page = await musicFrom(empty.pages, 'queen', { token: null, skip: 0 }, 12);
	expect(page.hits).toEqual([]);
	expect(empty.asked).toHaveLength(3);
	expect(page.next).toEqual({ token: 'p3', skip: 0 });
	const one = await musicFrom(innerTube(1).pages, 'queen', { token: null, skip: 12 }, 12);
	expect([one.hits.length, one.next]).toEqual([8, null]);
});

test('parseContinuation reads the songs shelf token InnerTube sends, and none on the last page', () => {
	const doc = {
		contents: { musicShelfRenderer: { continuations: [{ nextContinuationData: { continuation: 'EqI' } }] } }
	};
	expect(parseContinuation(doc)).toBe('EqI');
	expect(parseContinuation({ contents: {} })).toBeUndefined();
});

test('offset paging asks for the rows sent plus a page, and a short answer is the end', async () => {
	const all = range(0, 30);
	const asks: number[] = [];
	const src = {
		kind: 'local',
		search: async (_q: string, n: number) => (asks.push(n), all.slice(0, n))
	} as MediaResolver;
	const p1 = await offsetFrom(src, 'q', { token: null, skip: 0 }, 12);
	const p2 = await offsetFrom(src, 'q', p1.next!, 12);
	const p3 = await offsetFrom(src, 'q', p2.next!, 12);
	expect([p1.hits[0]?.sourceRef, p2.hits[0]?.sourceRef, p3.hits.length, p3.next]).toEqual(['v0', 'v12', 6, null]);
	expect(asks).toEqual([12, 24, 36]);
});

test('YouTubeResolver.from caches each continuation page, so a repeated ask fetches nothing', async () => {
	const yt = innerTube(3);
	const r = new YouTubeResolver(async () => [], { pages: yt.pages });
	await r.from('Queen', { token: null, skip: 0 }, 12);
	await r.from('queen ', { token: null, skip: 0 }, 12);
	expect(yt.asked).toEqual([undefined]);
	// Without pages it pages its plain search by offset (ytsearch).
	const plain = new YouTubeResolver(async (_q, n) => range(0, Math.min(n, 15)));
	expect((await plain.from('q', { token: null, skip: 12 }, 12)).hits.map((h) => h.sourceRef)).toEqual([
		'v12',
		'v13',
		'v14'
	]);
});

test('a cursor round-trips, and anything this server did not write is refused', () => {
	const c = { page: 1, at: { ytmusic: { token: 'EqI', skip: 12 }, local: { token: null, skip: 12 } } };
	expect(decodeCursor(encodeCursor(c))).toEqual(c);
	const bad = [
		'not base64 json',
		encodeCursor({ page: 0, at: { local: { token: null, skip: 0 } } }),
		encodeCursor({ page: ONLINE_PAGES, at: { local: { token: null, skip: 0 } } }),
		encodeCursor({ page: 1, at: {} }),
		encodeCursor({ page: 1, at: { evil: { token: null, skip: 0 } } } as never),
		encodeCursor({ page: 1, at: { local: { token: null, skip: -1 } } }),
		encodeCursor({ page: 1, at: { ytmusic: { token: 'x'.repeat(5000), skip: 0 } } }),
		encodeCursor({ page: 1.5, at: { local: { token: null, skip: 0 } } }),
		// A forged skip past what `page` pages could have sent would make a source fetch many times a real page.
		encodeCursor({ page: 1, at: { youtube: { token: null, skip: 1000 } } }),
		encodeCursor({ page: 1, at: { local: { token: null, skip: 13 } } }),
		encodeCursor({ page: ONLINE_PAGES - 1, at: { ytmusic: { token: 'EqI', skip: ONLINE_PAGES * 12 } } })
	];
	for (const raw of bad) expect(decodeCursor(raw)).toBeNull();
	// The deepest real cursor still decodes.
	const last = { page: ONLINE_PAGES - 1, at: { youtube: { token: null, skip: (ONLINE_PAGES - 1) * 12 } } };
	expect(decodeCursor(encodeCursor(last))).toEqual(last);
});
