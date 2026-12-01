// The phone's Behind the lyrics picker (proposal 31): the choices it offers, and where a stored style shows.
import { test, expect } from 'bun:test';
import { BACKDROP_CHOICES, SONG_COLOUR_SOURCES, backdropChoice } from '$lib/backdrop-choices';
import { TV_BACKGROUND_STYLES } from '$lib/contract';

test('only the built choices are offered: Black and Song colours, in that order', () => {
	expect(BACKDROP_CHOICES.map((c) => [c.id, c.label])).toEqual([
		['off', 'Black'],
		['song', 'Song colours']
	]);
});

test("every stored style shows under one choice, and each fixed colour is Song colours' one colour", () => {
	for (const s of ['song', 'gradient', 'singer', 'solid'] as const) expect(backdropChoice(s).id).toBe('song');
	expect(backdropChoice('off').id).toBe('off');
	for (const s of TV_BACKGROUND_STYLES) expect(backdropChoice(s.id)).toBeDefined();
	expect(SONG_COLOUR_SOURCES.map((s) => s.id)).toEqual(['song', 'gradient', 'singer', 'solid']);
});
