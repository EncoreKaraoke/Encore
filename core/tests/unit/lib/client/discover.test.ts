import { expect, test } from 'bun:test';
import type { CrateSummary, Shelf } from '$lib/contract';
import {
	isFirstTimer,
	moreCratesTitle,
	songShelves,
	songsLeft,
	songViewOf,
	statusLine
} from '$lib/client/discover/discover';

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

test('G-05 §7: song shelves in the server’s order; the crate and playlist markers carry no songs', () => {
	const order = songShelves([
		shelf('room-loves', 8),
		shelf('crates', 0),
		shelf('sung-tonight', 3),
		shelf('your-playlists', 0)
	]);
	expect(order.map((s) => s.id)).toEqual(['room-loves', 'sung-tonight']);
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

test('DL-00-32: "More crates from Alex" when one maker made them all, else "More crates"', () => {
	const crate = (by?: string) => ({ id: by ?? 'x', by: by ? { singerId: by } : undefined }) as CrateSummary;
	const names = (id: string) => ({ 's-alex': 'Alex', 's-bo': 'Bo' })[id];
	expect(moreCratesTitle([crate('s-alex'), crate('s-alex')], names)).toBe('More crates from Alex');
	expect(moreCratesTitle([crate('s-alex'), crate('s-bo')], names)).toBe('More crates');
	expect(moreCratesTitle([crate()], names)).toBe('More crates');
});
