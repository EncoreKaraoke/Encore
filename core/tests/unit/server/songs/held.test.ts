// #3933 (D-12): with nothing in the room that can make songs, a song still to be made is `held` on every list a phone
// reads, not "2 min to get ready".
import { expect, test } from 'bun:test';
import { EMPTY_SONG_PROFILE, type Media, type Song } from '$lib/contract';
import { heldWithoutMaker } from '$lib/server/songs/held';
import { listFor, shelvesFor, type ShelfSource } from '$lib/server/shelves/shelves';

const song = (state: Song['state']): Song => ({
	id: 's',
	title: 'Valerie',
	artist: '',
	durationSec: 200,
	state,
	duet: false,
	hasGuide: false,
	signColour: 'pink'
});

test('a song still to be made is held while nothing can make it; every other state stays as it is', () => {
	expect(heldWithoutMaker(song('prep'), false).state).toBe('held');
	expect(heldWithoutMaker(song('prep'), true).state).toBe('prep');
	for (const s of ['ready', 'cant', 'held'] as const) {
		expect(heldWithoutMaker(song(s), false).state).toBe(s);
		expect(heldWithoutMaker(song(s), true).state).toBe(s);
	}
});

const media = (i: number, made: boolean): Media => ({
	id: `m${i}`,
	source: 'youtube',
	sourceRef: `r${i}`,
	title: `Song ${i}`,
	durationSec: 200,
	stemStatus: made ? 'ready' : 'none',
	lyricsStatus: made ? 'ready' : undefined,
	instrumentalRef: made ? `derived/stems/m${i}.flac` : undefined,
	songProfile: EMPTY_SONG_PROFILE
});

function source(canMake?: boolean): ShelfSource {
	const lib = [media(1, true), media(2, false), media(3, false)];
	return {
		roomLoves: () => lib.map((m) => m.id),
		sungTonight: () => [],
		lastTime: () => [],
		library: () => lib,
		plays: () => new Map(),
		leadCrate: () => ({ name: 'Belters', songIds: lib.map((m) => m.id) }),
		hasCrates: () => false,
		hasPlaylists: () => false,
		...(canMake === undefined ? {} : { canMake: () => canMake })
	};
}

test("Discover's shelves and See all: an unmade song is held with no maker, prep with one, and prep when unsaid", () => {
	const states = (src: ShelfSource) => listFor(src, 'room-loves').map((s) => s.state);
	expect(states(source(false))).toEqual(['ready', 'held', 'held']);
	expect(states(source(true))).toEqual(['ready', 'prep', 'prep']);
	expect(states(source())).toEqual(['ready', 'prep', 'prep']);
	// The lead crate's shelf reads the same way.
	const lead = shelvesFor(source(false)).find((s) => s.title === 'Belters');
	expect(lead?.songs.map((s) => s.state)).toEqual(['ready', 'held', 'held']);
});

test("#3944: a song whose making failed reads cant on a shelf, with a maker or without, as Search's does", () => {
	const failed = { ...source(false), songFailed: (id: string) => id === 'm2' };
	expect(listFor(failed, 'room-loves').map((s) => s.state)).toEqual(['ready', 'cant', 'held']);
	expect(listFor({ ...failed, canMake: () => true }, 'room-loves').map((s) => s.state)).toEqual([
		'ready',
		'cant',
		'prep'
	]);
	expect(
		shelvesFor(failed)
			.find((s) => s.title === 'Belters')
			?.songs.map((s) => s.state)
	).toEqual(['ready', 'cant', 'held']);
});
