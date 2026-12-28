import { expect, test } from 'bun:test';
import type { CrateSummary, Shelf } from '$lib/contract';
import {
	discoverBlocks,
	featurable,
	HOME_SHELVES,
	isShelfId,
	leadCrateOf,
	leadOf,
	moreCratesOf,
	moreCratesTitle,
	shownSongs,
	songsLeft
} from '$lib/client/discover/discover';

// ENC-DISC-105 (G-05 §5, §7, §8): Discover's pure parts.

test('G-05-AT-10: last call counts the line and the song on stage', () => {
	expect(songsLeft(0, true)).toBe(1);
	expect(songsLeft(4, false)).toBe(4);
});

const shelf = (id: Shelf['id'], n: number): Shelf => ({
	id,
	title: `shelf.${id}.title`,
	songs: Array.from({ length: n }, (_, i) => ({
		id: `${id}-${i}`,
		title: `Song ${i}`,
		artist: 'A',
		durationSec: 200,
		state: 'ready',
		duet: false,
		hasGuide: true,
		signColour: 'pink'
	})),
	seeAll: true
});

const blockIds = (b: ReturnType<typeof discoverBlocks>) =>
	b.map((x) => (x.kind === 'shelf' ? x.shelf.id : x.kind === 'crates' ? 'tiles' : 'lists'));

test('#5295 (G-05 §3.10): your playlists at their marker, before You sang last time; with none, nothing', () => {
	const shelves = [shelf('room-loves', 8), shelf('your-playlists', 0), shelf('you-sang-last-time', 3)];
	expect(blockIds(discoverBlocks(shelves, false, true))).toEqual(['room-loves', 'lists', 'you-sang-last-time']);
	expect(blockIds(discoverBlocks(shelves, false, false))).toEqual(['room-loves', 'you-sang-last-time']);
	// No marker: after the song shelves.
	expect(blockIds(discoverBlocks([shelf('room-loves', 8)], false, true))).toEqual(['room-loves', 'lists']);
});

test('G-05 §7: shelves in the server’s order, with the crate tiles at the crates marker', () => {
	const shelves = [shelf('room-loves', 8), shelf('crates', 0), shelf('sung-tonight', 3), shelf('your-playlists', 0)];
	expect(blockIds(discoverBlocks(shelves, true))).toEqual(['room-loves', 'tiles', 'sung-tonight']);
	// No tiles to draw: the marker draws nothing.
	expect(blockIds(discoverBlocks(shelves, false))).toEqual(['room-loves', 'sung-tonight']);
	// No marker (or no shelves at all): the tiles go after the song shelves.
	expect(blockIds(discoverBlocks([shelf('room-loves', 8)], true))).toEqual(['room-loves', 'tiles']);
	expect(blockIds(discoverBlocks([], true))).toEqual(['tiles']);
});

test('AT-W-30: a shelf this phone hid draws nothing, its crate or playlist tiles too, marker or not', () => {
	const shelves = [shelf('room-loves', 8), shelf('crates', 0), shelf('sung-tonight', 3), shelf('your-playlists', 0)];
	const hide =
		(...ids: string[]) =>
		(id: Shelf['id']) =>
			ids.includes(id);
	expect(blockIds(discoverBlocks(shelves, true, true, hide('room-loves')))).toEqual(['tiles', 'sung-tonight', 'lists']);
	expect(blockIds(discoverBlocks(shelves, true, true, hide('crates', 'your-playlists')))).toEqual([
		'room-loves',
		'sung-tonight'
	]);
	expect(blockIds(discoverBlocks([shelf('room-loves', 8)], true, true, hide('crates')))).toEqual([
		'room-loves',
		'lists'
	]);
});

test('AT-W-30: Home shelves lists every shelf once; only the crate shelves can be featured', () => {
	expect(new Set(HOME_SHELVES).size).toBe(HOME_SHELVES.length);
	expect(HOME_SHELVES.filter(featurable)).toEqual(['featured-crate', 'crates']);
	expect(isShelfId('room-loves')).toBe(true);
	expect(isShelfId('nope')).toBe(false);
});

test('G-05 §4: the lead shelf’s crate is the featured one, else the phase’s, and only when it is the shelf', () => {
	const crate = (id: string, over: Partial<CrateSummary>) =>
		({ id, name: id, phase: null, featured: false, ...over }) as CrateSummary;
	const lead = (title: string): Shelf => ({ ...shelf('featured-crate', 3), title });
	const crates = [
		crate('Warm up', { phase: 'warmup' }),
		crate('Bangers', { featured: true, by: { singerId: 's-alex' } })
	];
	expect(leadCrateOf(lead('Bangers'), crates, 'warmup')?.id).toBe('Bangers');
	expect(leadCrateOf(lead('Warm up'), [crates[0]!], 'warmup')?.id).toBe('Warm up');
	// The server's lead is not in the crates list (it did not load): no crate, so no "Picked by". The server leads
	// only with a crate guests can browse (#5294), so the two otherwise agree.
	expect(leadCrateOf(lead('Late ones'), crates, 'late')).toBeUndefined();
});

test('G-05 §4: "More crates" leaves out the lead crate, and with only the lead the row goes', () => {
	const crate = (id: string, over: Partial<CrateSummary> = {}) =>
		({ id, name: id, phase: null, featured: false, ...over }) as CrateSummary;
	const bangers = crate('Bangers', { featured: true });
	const duets = crate('Duets');
	const lists = (shelves: Shelf[], crates: CrateSummary[]) => ({ shelves, crates, playlists: [] });
	const leadShelf = { ...shelf('featured-crate', 3), title: 'Bangers' };
	const lead = leadOf(lists([leadShelf], [bangers, duets]), 'peak');
	expect(lead?.id).toBe('Bangers');
	expect(moreCratesOf([bangers, duets], lead).map((c) => c.id)).toEqual(['Duets']);
	const alone = moreCratesOf([bangers], lead);
	expect(alone).toEqual([]);
	expect(blockIds(discoverBlocks([leadShelf, shelf('crates', 0)], alone.length > 0))).toEqual(['featured-crate']);
	// No lead shelf showing (no songs, or none sent): every crate is a tile.
	expect(leadOf(lists([{ ...leadShelf, songs: [] }], [bangers]), 'peak')).toBeUndefined();
	expect(moreCratesOf([bangers, duets], undefined)).toHaveLength(2);
});

test('G-05 §3.7: The room loves shows its first 8 on Discover; every other shelf shows all it is sent', () => {
	expect(shownSongs(shelf('room-loves', 20)).map((s) => s.id)).toEqual(shelf('room-loves', 8).songs.map((s) => s.id));
	expect(shownSongs(shelf('room-loves', 5))).toHaveLength(5);
	expect(shownSongs(shelf('featured-crate', 12))).toHaveLength(12);
	expect(shownSongs(shelf('sung-tonight', 20))).toHaveLength(20);
});

test('DL-00-32: "More crates from Alex" when one maker made them all, else "More crates"', () => {
	const crate = (by?: string) => ({ id: by ?? 'x', by: by ? { singerId: by } : undefined }) as CrateSummary;
	const names = (id: string) => ({ 's-alex': 'Alex', 's-bo': 'Bo' })[id];
	expect(moreCratesTitle([crate('s-alex'), crate('s-alex')], names)).toBe('More crates from Alex');
	expect(moreCratesTitle([crate('s-alex'), crate('s-bo')], names)).toBe('More crates');
	expect(moreCratesTitle([crate()], names)).toBe('More crates');
});
