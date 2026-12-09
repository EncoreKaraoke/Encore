// #2881: The room loves' head, folded from the play log.
import { test, expect } from 'bun:test';
import { artistsOf, weeksOf, WEEKS } from '$lib/server/media/room-history';

const NOW = 1_700_000_000_000;
const WEEK = 7 * 86_400_000;

test('weeksOf: 12 weeks oldest first, the last ending now; older plays and clock-skewed ones drop out', () => {
	const w = weeksOf([NOW, NOW - 1, NOW - WEEK + 1, NOW - WEEK, NOW - 11 * WEEK - 1, NOW - 12 * WEEK, NOW + 5], NOW);
	expect(w).toHaveLength(WEEKS);
	expect(w[11]).toBe(3);
	expect(w[10]).toBe(1);
	expect(w[0]).toBe(1);
	expect(w.reduce((a, b) => a + b, 0)).toBe(5);
});

test('artistsOf: summed per artist, most sung first, ties by name, at most 5; no name is left out', () => {
	const artist: Record<string, string | undefined> = { a: 'Queen', b: 'Queen', c: 'ABBA', d: undefined };
	for (const id of ['e', 'f', 'g', 'h']) artist[id] = `Band ${id}`;
	const plays = Object.keys(artist).map((mediaId, i) => ({ mediaId, plays: i === 3 ? 50 : 2 }));
	expect(artistsOf(plays, (id) => artist[id])).toEqual([
		{ name: 'Queen', sings: 4 },
		{ name: 'ABBA', sings: 2 },
		{ name: 'Band e', sings: 2 },
		{ name: 'Band f', sings: 2 },
		{ name: 'Band g', sings: 2 }
	]);
});
