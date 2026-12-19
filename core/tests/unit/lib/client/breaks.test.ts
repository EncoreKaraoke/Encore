// #5676 Skip a break, the phone's half (G-24-AT-20, H-05-AT-18): the break at the playhead, and the op its Skip sends.
import { expect, test } from 'bun:test';
import { gapAt, introGap, skipOpOf } from '$lib/client/turn/breaks';

/** A 30 s intro, a 14 s solo, a 9 s break and a 20 s outro to the song's 120 s end. */
const spans = [
	{ start: 30, end: 40 },
	{ start: 44, end: 50 },
	{ start: 64, end: 70 },
	{ start: 79, end: 100 }
];

test('inside a line there is no break; in a gap the count is to the next line', () => {
	expect(gapAt(spans, 120, 35)).toBeNull();
	expect(gapAt(spans, 120, 52)).toMatchObject({ part: 'solo', left: 12, skippable: true, gap: { next: 2 } });
	// Under 12 s: Instrumental, but no Skip.
	expect(gapAt(spans, 120, 71)).toMatchObject({ part: 'solo', left: 8, skippable: false });
	// The last 7 s of a long gap: the line stays, Skip goes.
	expect(gapAt(spans, 120, 57)).toMatchObject({ left: 7, skippable: false });
	expect(gapAt(spans, 120, 56.9)?.skippable).toBe(true);
});

test('the intro counts from 0 and the outro to the song’s end', () => {
	expect(gapAt(spans, 120, 1)).toMatchObject({ part: 'intro', left: 29, skippable: true, gap: { next: 0 } });
	expect(gapAt(spans, 120, 101)).toMatchObject({ part: 'outro', left: 19, skippable: true, gap: { next: 4 } });
	// With no length known, there is no outro.
	expect(gapAt(spans, 0, 101)).toBeNull();
});

test('unsynced lyrics (every time 0) have no breaks', () => {
	expect(gapAt([{ start: 0, end: 0 }], 120, 10)).toBeNull();
});

test('a lead-in of 12 s or more offers Skip intro while more than 7 s are left', () => {
	expect(introGap(24, 1)).toMatchObject({ part: 'intro', left: 23, skippable: true });
	expect(introGap(10, 1)?.skippable).toBe(false);
	expect(introGap(24, 17.5)?.skippable).toBe(false);
});

test('the intro and a solo send a seek, the outro a skip, each naming its gap', () => {
	const solo = gapAt(spans, 120, 52)!;
	expect(skipOpOf('t1', solo)).toEqual({ op: 'play.seek', turnId: 't1', toSec: 60, fromGap: 2 });
	const outro = gapAt(spans, 120, 101)!;
	expect(skipOpOf('t1', outro)).toEqual({ op: 'play.skip', turnId: 't1', fromGap: 4 });
});
