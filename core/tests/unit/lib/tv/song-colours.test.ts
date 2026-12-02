// Song colours' record on the TV: read defensively off disk, and turned into a 0..1 swell on the lyrics' clock.
import { test, expect } from 'bun:test';
import { parseSongVisual, swellAt } from '$lib/tv/song-colours';

const rec = (over: Record<string, unknown> = {}) =>
	parseSongVisual({
		binMs: 50,
		energy: [0, 255, 255, 0, 0, 0, 0, 0, 0, 0],
		onsetsMs: [200],
		palette: ['#3b2a52', '#173a3a', '#3a2a1c'],
		...over
	});

test('a well-formed record parses, and a bad palette alone degrades to none', () => {
	expect(rec()?.palette).toEqual(['#3b2a52', '#173a3a', '#3a2a1c']);
	for (const palette of [null, ['#fff'], ['red', 'green', 'blue'], ['#3b2a52', '#173a3a', 'url(x)'], 'x'])
		expect(rec({ palette })?.palette).toBeNull();
});

test('anything that is not the record is null, never a throw', () => {
	for (const bad of [
		null,
		3,
		'x',
		[],
		{},
		{ binMs: 0, energy: [], onsetsMs: [] },
		{ binMs: 50, energy: ['a'], onsetsMs: [] }
	])
		expect(parseSongVisual(bad)).toBeNull();
});

test('the swell follows the energy between bins', () => {
	const v = rec({ onsetsMs: [] });
	expect(swellAt(v, 0)).toBe(0);
	expect(swellAt(v, 0.05)).toBeCloseTo(0.65, 5); // bin 1 at full energy
	expect(swellAt(v, 0.025)).toBeCloseTo(0.325, 5); // halfway up the ramp
	expect(swellAt(v, 99)).toBe(0); // past the end holds the last bin
	expect(swellAt(v, -1)).toBe(0);
});

test('an onset kicks the swell up on its own bin and the kick fades within a quarter second', () => {
	const v = rec();
	const at = swellAt(v, 0.2);
	expect(at).toBeCloseTo(0.45, 5); // silent bin, full kick
	expect(swellAt(v, 0.199)).toBe(0); // just before the onset: nothing yet
	expect(swellAt(v, 0.3)).toBeLessThan(at);
	expect(swellAt(v, 0.45)).toBe(0);
});

test('no record, or an empty one, is a still stage', () => {
	expect(swellAt(null, 1)).toBe(0);
	expect(swellAt(rec({ energy: [] }), 1)).toBe(0);
});
