import './svelte-module';
import { expect, test } from 'bun:test';
import { SIGNS, type Song } from '$lib/contract';
import { songViewOf } from '$lib/party/song-view';

const { PartyStore } = await import('$lib/party/store.svelte');

// #3964: one view per song, so a song looks the same on every list: its own colour and its own tags.

const song = (id: string, over: Partial<Song> = {}): Song => ({
	id,
	title: id,
	artist: 'A',
	durationSec: 200,
	state: 'ready',
	duet: false,
	hasGuide: false,
	signColour: SIGNS[id.length % SIGNS.length]!,
	...over
});

test('a song’s view: its fields, its own colour and its tags', () => {
	expect(songViewOf(song('abc', { year: 1999, state: 'prep', duet: true, makeMin: 7 }))).toEqual({
		id: 'abc',
		title: 'abc',
		artist: 'A',
		year: 1999,
		durationSec: 200,
		state: 'prep',
		duet: true,
		signColour: SIGNS[3]!,
		tags: [
			{ label: '7 min', variant: 'warn', icon: 'clock', spoken: 'Takes about 7 min to get ready' },
			{ label: 'Duet', variant: 'neutral', icon: 'duet' }
		],
		makeMin: 7
	});
	// #5160: no make time on the wire, no number on the tag and none on the view.
	const unknown = songViewOf(song('abc', { state: 'prep' }));
	expect(unknown.tags[0]?.label).toBe('To make');
	expect('makeMin' in unknown).toBe(false);
	expect('year' in songViewOf(song('x'))).toBe(false);
});

test('#5484: the view carries the song’s cover when the wire has one', () => {
	const art = 'https://i.ytimg.com/vi/abc/mqdefault.jpg';
	expect(songViewOf(song('x', { art })).art).toBe(art);
	expect('art' in songViewOf(song('x'))).toBe(false);
});

test('the same song looks the same in any list, at any place, and keeps its colour when the list is reordered', () => {
	const list = ['a', 'bb', 'ccc', 'dddd', 'eeeee'].map((id) => song(id, { sung: 4 }));
	const once = new Map(list.map((s) => [s.id, songViewOf(s)]));
	for (const order of [list, [...list].reverse(), [list[2]!, list[0]!]])
		for (const s of order) expect(songViewOf(s)).toEqual(once.get(s.id)!);
	// Five songs, four colours: the fifth is not forced to pink by its place.
	expect(list.map((s) => songViewOf(s).signColour)).toEqual(list.map((s) => s.signColour));
});

test('the store’s song view is that view', () => {
	const store = new PartyStore();
	const s = song('m1', { state: 'held', signColour: 'lilac' });
	store.songs.set(s.id, s);
	expect(store.songView('m1')).toEqual(songViewOf(s));
});
