import { expect, test } from 'bun:test';
import { EMPTY_SONG_PROFILE, type Media, type Song } from '$lib/contract';
import { pageFor, type ShelfSource } from '$lib/server/shelves/shelves';
import { badFilter, filterOf, joinPages, rowViewOf, shelfOfSlug, tagsOf } from '$lib/client/discover/see-all';

// ENC-DISC-107 (G-07 §1, §5, §7; D-10, AR-13): See all's pure parts, and its paging against the server's own pages.

test('G-07-AT-09: the four slugs name their shelves (D-10); anything else is no shelf, so the load 404s to S-03', () => {
	expect(shelfOfSlug('room')).toBe('room-loves');
	expect(shelfOfSlug('tonight')).toBe('sung-tonight');
	expect(shelfOfSlug('last')).toBe('you-sang-last-time');
	expect(shelfOfSlug('ready')).toBe('ready-tonight');
	for (const nope of ['nope', 'room-loves', 'constructor', '__proto__', '']) expect(shelfOfSlug(nope)).toBeNull();
});

test('G-07-AT-14: only `f=ready` is a filter; any other `f` is dropped before a request, and no `f` is All', () => {
	expect(filterOf('ready')).toBe('ready');
	expect(filterOf(null)).toBe('all');
	expect(badFilter(null)).toBe(false);
	expect(badFilter('ready')).toBe(false);
	for (const f of ['duets', 'all', '', 'READY']) expect(badFilter(f)).toBe(true);
});

test('G-07-AT-06: a ready row carries no prep or can’t tag; prep, can’t and held say why; Duet rides along', () => {
	const labels = (s: Pick<Song, 'state' | 'duet'>) => tagsOf(s).map((x) => x.label);
	expect(labels({ state: 'ready', duet: false })).toEqual([]);
	expect(labels({ state: 'prep', duet: false })).toEqual(['2 min to get ready']);
	expect(tagsOf({ state: 'prep', duet: false })[0]?.spoken).toBe('Takes about 2 minutes to get ready');
	expect(labels({ state: 'cant', duet: false })).toEqual(["Can't make tonight"]);
	expect(labels({ state: 'held', duet: true })).toEqual(['On hold', 'Duet']);
	expect(labels({ state: 'ready', duet: true })).toEqual(['Duet']);
});

test('C2: "Sung 6× here" from 3 plays on the box, after why and Duet (app.js `tagsFor`)', () => {
	const labels = (s: Pick<Song, 'state' | 'duet' | 'sung'>) => tagsOf(s).map((x) => x.label);
	expect(labels({ state: 'ready', duet: false, sung: 6 })).toEqual(['Sung 6× here']);
	expect(labels({ state: 'ready', duet: false, sung: 2 })).toEqual([]);
	expect(labels({ state: 'prep', duet: true, sung: 5 })).toEqual(['2 min to get ready', 'Duet', 'Sung 5× here']);
});

test("a row wears the sign colour the wire gives, else the list's turn", () => {
	const song: Song = {
		id: 'a',
		title: 'A',
		artist: 'B',
		durationSec: 1,
		state: 'ready',
		duet: false,
		hasGuide: false,
		signColour: 'pink'
	};
	// A colourless song (an older core): #3964 removes this fallback.
	expect(rowViewOf({ ...song, signColour: undefined } as unknown as Song, 1).signColour).toBe('cyan');
	expect(rowViewOf({ ...song, signColour: 'orange' } as Song, 1).signColour).toBe('orange');
});

const media = (i: number): Media => {
	const ready = i % 2 === 0;
	return {
		id: `m${String(i).padStart(3, '0')}`,
		source: 'youtube',
		sourceRef: `r${i}`,
		title: `Song ${i}`,
		durationSec: 200,
		stemStatus: ready ? 'ready' : 'none',
		lyricsStatus: ready ? 'ready' : undefined,
		instrumentalRef: ready ? `derived/stems/m${i}.flac` : undefined,
		songProfile: EMPTY_SONG_PROFILE
	};
};

test('G-07-AT-13, AT-06: 120 songs come in pages of 50, 50 and 20, joined with no row twice; the chips count the whole list', () => {
	const lib = Array.from({ length: 120 }, (_, i) => media(i));
	const src: ShelfSource = {
		roomLoves: () => lib.map((m) => m.id),
		sungTonight: () => [],
		lastTime: () => [],
		library: () => lib,
		plays: () => new Map(),
		leadCrate: () => null,
		hasCrates: () => false,
		hasPlaylists: () => false
	};
	const pages: number[] = [];
	let shown: Song[] = [];
	let cursor: string | null = null;
	do {
		const pg = pageFor(src, 'room-loves', cursor, null);
		if (pg === 'bad_request') throw new Error('bad_request');
		expect([pg.total, pg.readyCount]).toEqual([120, 60]);
		pages.push(pg.songs.length);
		shown = joinPages(shown, pg.songs);
		cursor = pg.next ?? null;
	} while (cursor);
	expect(pages).toEqual([50, 50, 20]);
	expect(shown.map((s) => s.id)).toEqual(lib.map((m) => m.id));
	expect(new Set(shown.map((s) => s.id)).size).toBe(120);

	// A song read again on the next page (it moved up between two reads) keeps its first place.
	const again = joinPages(shown.slice(0, 50), [shown[49]!, ...shown.slice(50, 52)]);
	expect(again.map((s) => s.id)).toEqual(shown.slice(0, 52).map((s) => s.id));
	// Ready now: the full list's counts still, and only ready rows (AT-06).
	const ready = pageFor(src, 'room-loves', null, 'ready');
	if (ready === 'bad_request') throw new Error('bad_request');
	expect([ready.total, ready.readyCount, ready.songs.length]).toEqual([120, 60, 50]);
	expect(ready.songs.map((s, i) => rowViewOf(s, i)).flatMap((v) => v.tags)).toEqual([]);
});

test('G-07: a See all row carries its plays on this box, so C2 says "Sung 4× here"; a song never played has none', () => {
	const lib = [media(0), media(1)];
	const src: ShelfSource = {
		roomLoves: () => lib.map((m) => m.id),
		sungTonight: () => [],
		lastTime: () => [],
		library: () => lib,
		plays: () => new Map([[lib[0]!.id, 4]]),
		leadCrate: () => null,
		hasCrates: () => false,
		hasPlaylists: () => false
	};
	const pg = pageFor(src, 'room-loves', null, null);
	if (pg === 'bad_request') throw new Error('bad_request');
	expect(pg.songs.map((s) => s.sung)).toEqual([4, undefined]);
	expect(rowViewOf(pg.songs[0]!, 0).tags.map((x) => x.label)).toContain('Sung 4× here');
});
