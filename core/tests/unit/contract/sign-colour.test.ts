// #3960: one colour per song. The colour is a pure function of the id, so the TV, the phone and every list agree, and
// every server path that builds a Song (one `songOf`, the history stub, the recap) carries it.
import { test, expect } from 'bun:test';
import { SIGNS, signColourOf, type Media } from '$lib/contract';
import { songOf } from '$lib/server/realtime/room-snapshot';
import { recapSongOf } from '$lib/server/nights/recap';

test('the same id always gives the same colour', () => {
	for (const id of ['m1', 'valerie', '01JX0000000000000000000000', '']) expect(signColourOf(id)).toBe(signColourOf(id));
	// Pinned: a change here repaints every song in every room.
	expect(['m1', 'm2', 'm3', 'm4'].map(signColourOf)).toEqual(['lilac', 'orange', 'cyan', 'pink']);
});

test('over a few hundred ids all four colours occur, none starved', () => {
	const counts = new Map<string, number>();
	for (let i = 0; i < 400; i++) {
		const c = signColourOf(`media-${i}`);
		counts.set(c, (counts.get(c) ?? 0) + 1);
	}
	expect([...counts.keys()].sort()).toEqual([...SIGNS].sort());
	for (const n of counts.values()) expect(n).toBeGreaterThan(60);
});

test('a song from its media row and a recap song carry the colour of their id', () => {
	const m = { id: 'abc', title: 'T', artist: 'A', durationSec: 200 } as Media;
	expect(songOf(m).signColour).toBe(signColourOf('abc'));
	expect(recapSongOf('abc', m).signColour).toBe(signColourOf('abc'));
});
