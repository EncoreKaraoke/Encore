import { expect, test } from 'bun:test';
import type { CrateSummary, Shelf } from '$lib/contract';
import {
	discoverBlocks,
	isFirstTimer,
	leadCrateOf,
	leadOf,
	moreCratesOf,
	moreCratesTitle,
	shownSongs,
	songsLeft,
	songViewOf,
	statusLine
} from '$lib/client/discover/discover';
import { tileViewOf } from '$lib/client/discover/see-all';

// ENC-DISC-105 (G-05 §5, §7, §8): Discover's pure parts.

test('G-05-AT-11: the status line names who sings, "you’re" on your own song, both for a duet, idle when nobody', () => {
	const theo = { id: 's-theo', firstName: 'Theo' };
	const mina = { id: 's-mina', firstName: 'Mina' };
	expect(statusLine({ here: 8, singers: [theo], meId: 's-sam' })).toBe('8 here · Theo is singing');
	expect(statusLine({ here: 8, singers: [theo, mina], meId: 's-sam' })).toBe('8 here · Theo and Mina are singing');
	expect(statusLine({ here: 8, singers: [theo, mina], meId: 's-mina' })).toBe('8 here · you’re singing');
	expect(statusLine({ here: 3, singers: [], meId: 's-sam' })).toBe('3 here · next song soon');
});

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
		hasGuide: true
	})),
	seeAll: true
});

const blockIds = (b: ReturnType<typeof discoverBlocks>) => b.map((x) => (x.kind === 'shelf' ? x.shelf.id : 'tiles'));

test('G-05 §7: shelves in the server’s order, with the crate tiles at the crates marker', () => {
	const shelves = [shelf('room-loves', 8), shelf('crates', 0), shelf('sung-tonight', 3), shelf('your-playlists', 0)];
	expect(blockIds(discoverBlocks(shelves, true))).toEqual(['room-loves', 'tiles', 'sung-tonight']);
	// No tiles to draw: the marker draws nothing.
	expect(blockIds(discoverBlocks(shelves, false))).toEqual(['room-loves', 'sung-tonight']);
	// No marker (or no shelves at all): the tiles go after the song shelves.
	expect(blockIds(discoverBlocks([shelf('room-loves', 8)], true))).toEqual(['room-loves', 'tiles']);
	expect(blockIds(discoverBlocks([], true))).toEqual(['tiles']);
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
	// The server's lead is not in the browse list (under 3 ready): no crate, so no "Picked by".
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

test('G-05-AT-09: a first-time guest has no playlists and no last night', () => {
	expect(isFirstTimer({ shelves: [shelf('room-loves', 8)], crates: [], playlists: [] })).toBe(true);
	expect(isFirstTimer({ shelves: [shelf('you-sang-last-time', 3)], crates: [], playlists: [] })).toBe(false);
	expect(
		isFirstTimer({ shelves: [], crates: [], playlists: [{ id: 'p', name: 'Road', count: 2, readyCount: 2 } as never] })
	).toBe(false);
});

test('a server song as the card’s view: its fields, and sign colours turning along the shelf', () => {
	const s = shelf('room-loves', 5).songs;
	const views = s.map(songViewOf);
	expect(views[0]).toMatchObject({ id: 'room-loves-0', title: 'Song 0', state: 'ready', tags: [] });
	expect(views.map((v) => v.signColour)).toEqual(['pink', 'cyan', 'orange', 'lilac', 'pink']);
});

test('G-05 §3.7: The room loves shows its first 8 on Discover; every other shelf shows all it is sent', () => {
	expect(shownSongs(shelf('room-loves', 20)).map((s) => s.id)).toEqual(shelf('room-loves', 8).songs.map((s) => s.id));
	expect(shownSongs(shelf('room-loves', 5))).toHaveLength(5);
	expect(shownSongs(shelf('featured-crate', 12))).toHaveLength(12);
	expect(shownSongs(shelf('sung-tonight', 20))).toHaveLength(20);
});

test("a shelf's tile: the song's own sign colour when the server sends one, else turning along; its state's tag", () => {
	const [a, b] = shelf('room-loves', 2).songs;
	expect(tileViewOf({ ...a!, signColour: 'lilac' }, 0).signColour).toBe('lilac');
	expect(tileViewOf(b!, 1).signColour).toBe('cyan');
	expect(tileViewOf({ ...a!, state: 'prep' }, 0).tags).toEqual([
		{ label: 'Needs ~2 min prep', variant: 'warn', icon: 'cloud' }
	]);
	expect(tileViewOf(a!, 0).tags).toEqual([]);
});

test('DL-00-32: "More crates from Alex" when one maker made them all, else "More crates"', () => {
	const crate = (by?: string) => ({ id: by ?? 'x', by: by ? { singerId: by } : undefined }) as CrateSummary;
	const names = (id: string) => ({ 's-alex': 'Alex', 's-bo': 'Bo' })[id];
	expect(moreCratesTitle([crate('s-alex'), crate('s-alex')], names)).toBe('More crates from Alex');
	expect(moreCratesTitle([crate('s-alex'), crate('s-bo')], names)).toBe('More crates');
	expect(moreCratesTitle([crate()], names)).toBe('More crates');
});
