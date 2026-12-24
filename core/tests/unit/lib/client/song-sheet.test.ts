import { expect, test } from 'bun:test';
import { fullLineShown, placeLine, previewOf, primaryOf, type SheetFacts } from '$lib/client/song/song';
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

test('G-10-AT-07: a song the box can’t make has no place line, a disabled primary and the plate (DL-OWN-20)', () => {
	expect(placeLine(facts({ state: 'cant' }))).toBeNull();
	expect(primaryOf(facts({ state: 'cant', pick: { next: true } }))).toBe('cant');
	expect(t.song.cant).toEqual({ title: "Can't be made tonight", body: 'Try one of these' });
	expect(t.song.cantAdd).toBe("Can't add tonight");
});

test('G-10 §8: the sub line drops what it doesn’t have', () => {
	expect(t.song.sub('Amy Winehouse', 2007, '3:53')).toBe(`Amy Winehouse${SEP}2007${SEP}3:53`);
	expect(t.song.sub('', undefined, '0:08')).toBe('0:08');
});

test("#3902: the preview counts each song ahead, as the server's etaMin for the same place does", () => {
	// Two 3-min songs ahead, 1 min left on stage: 1 + 3 + 3 = 7 min (an intro adds no fixed time, #5260).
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
	expect(previewOf(line)).toEqual({ place: 3, etaMin: 7 });
	expect(previewOf(line).etaMin).toBe(etaOf(line, 2));
});

test('#6174: the box line shows for a song Add would make while storage is low, and nowhere else', () => {
	const low = [{ id: 'space', key: 'storage' }];
	expect(fullLineShown('prep', 'add', low)).toBe(true);
	expect(fullLineShown('held', 'late', low)).toBe(true);
	// Ready songs still play; a cant has its own plate; your own pick has nothing to add.
	expect(fullLineShown('ready', 'add', low)).toBe(false);
	expect(fullLineShown('cant', 'cant', low)).toBe(false);
	expect(fullLineShown('prep', 'seeLine', low)).toBe(false);
	// Freed storage (or only the maker warning) clears it.
	expect(fullLineShown('prep', 'add', [])).toBe(false);
	expect(fullLineShown('prep', 'add', [{ key: 'maker' }])).toBe(false);
});
