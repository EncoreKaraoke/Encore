import { expect, test } from 'bun:test';
import { placeLine, previewOf, primaryOf, type SheetFacts } from '$lib/client/song/song';
import { etaOf } from '$lib/party/derive';
import { t } from '$lib/copy';
import { SEP } from '$lib/copy/sep';

// ENC-SONG-110 (G-10 §5, §7, §8): the song sheet's place line and primary.

const facts = (over: Partial<SheetFacts> = {}): SheetFacts => ({
	state: 'ready',
	pick: null,
	busy: false,
	lastCall: false,
	left: 4,
	preview: { place: 3, etaMin: 10 },
	...over
});

test('G-10-AT-07: not in the line, you’d be 3rd · about 10 min, and Add', () => {
	expect(placeLine(facts())).toEqual({ text: `You'd be 3rd${SEP}about 10 min` });
	expect(primaryOf(facts())).toBe('add');
});

test('G-10-AT-07: your next pick names its place; a later pick says so; both see it in the line', () => {
	const next = facts({ pick: { next: true, place: 3, etaMin: 12 } });
	expect(placeLine(next)).toEqual({ text: `Your next turn${SEP}3rd${SEP}about 12 min` });
	expect(primaryOf(next)).toBe('seeLine');
	expect(placeLine(facts({ pick: { next: false } }))).toEqual({ text: `In your songs${SEP}a later round` });
});

test('G-10 §5: with a turn already, or singing, a new song goes in a later round', () => {
	expect(placeLine(facts({ busy: true }))).toEqual({ text: 'Goes in your songs, a later round' });
	expect(primaryOf(facts({ busy: true }))).toBe('add');
});

test('G-10-AT-08: last call, with a turn already, might not make it: Add anyway, no full-width Add', () => {
	const late = facts({ lastCall: true, busy: true, left: 1 });
	expect(placeLine(late)).toEqual({
		text: `Last call: about 1 song left tonight${SEP}`,
		late: 'might not make it tonight'
	});
	expect(primaryOf(late)).toBe('late');
	expect(placeLine(facts({ lastCall: true, left: 3 }))).toEqual({
		text: `Last call: about 3 songs left tonight${SEP}you'd be last`
	});
	expect(primaryOf(facts({ lastCall: true }))).toBe('add');
});

test('G-10-AT-07: a song the box can’t make has no place line, a disabled primary and the plate (R5-21)', () => {
	expect(placeLine(facts({ state: 'cant' }))).toBeNull();
	expect(primaryOf(facts({ state: 'cant', pick: { next: true } }))).toBe('cant');
	expect(t.song.cant).toEqual({ title: "Can't be made tonight", body: 'Try one of these' });
});

test('G-10 §8: the sub line drops what it doesn’t have', () => {
	expect(t.song.sub('Amy Winehouse', 2007, '3:53')).toBe(`Amy Winehouse${SEP}2007${SEP}3:53`);
	expect(t.song.sub('', undefined, '0:08')).toBe('0:08');
});

test("#3902: the preview counts each song ahead's intro card, as the server's etaMin for the same place does", () => {
	// Two 3-min songs ahead, 1 min left on stage, a 30 s intro card: 1 + 3.5 + 3.5 = 8 min, not 7.
	const line = {
		lineOrder: ['t1', 't2'],
		turns: new Map([
			['t1', { songId: 's1' }],
			['t2', { songId: 's2' }]
		]),
		songs: new Map([
			['s1', { durationSec: 180 }],
			['s2', { durationSec: 180 }]
		]),
		now: { durationSec: 200, positionSec: 140 }
	};
	expect(previewOf(line, 30_000)).toEqual({ place: 3, etaMin: 8 });
	expect(previewOf(line, 30_000).etaMin).toBe(etaOf(line, 2, 30_000));
	expect(previewOf(line, 0)).toEqual({ place: 3, etaMin: 7 });
});
