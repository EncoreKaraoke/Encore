// #5676 (03 D-05 Skip a break): a song's instrumental gaps read off its LyricDoc, the one rule the TV's Instrumental
// row, the phones and the server's skip share.
import { describe, expect, test } from 'bun:test';
import type { LyricDoc } from '$lib/contract/state';
import {
	gapsOf,
	inGap,
	longGap,
	skipGap,
	skipLanding,
	spansOf,
	INSTRUMENTAL_GAP_SEC,
	SKIP_GAP_SEC,
	SKIP_SHOWN_SEC,
	SKIP_TAKEN_SEC
} from '$lib/lyric-gaps';
import { buildLines, longGap as tvLongGap } from '$lib/tv/stage/lyricsEngine';
import { lyricsOfDoc } from '$lib/tv/screens/t04';

/** A 30 s intro, a 4 s breath, a 14 s solo, a 9 s break and a 20 s outro to the song's 120 s end. */
const lines = [
	{ start: 30, end: 40 },
	{ start: 44, end: 50 },
	{ start: 64, end: 70 },
	{ start: 79, end: 100 }
];

describe('the gaps', () => {
	test('the TV keeps its 8 s Instrumental rule, now read from the shared module', () => {
		expect(INSTRUMENTAL_GAP_SEC).toBe(8);
		expect(tvLongGap).toBe(longGap);
	});

	test('every gap of 8 s or more, the intro from 0 and the outro to the song end', () => {
		expect(gapsOf(lines, 120)).toEqual([
			{ next: 0, from: 0, to: 30 },
			{ next: 2, from: 50, to: 64 },
			{ next: 3, from: 70, to: 79 },
			{ next: 4, from: 100, to: 120 }
		]);
	});

	test('the gaps before a line are the ones longGap marks Instrumental on the TV', () => {
		const marked = lines.map((_, i) => longGap(lines, i));
		expect(gapsOf(lines, 0).map((g) => g.next)).toEqual(marked.flatMap((m, i) => (m ? [i] : [])));
	});

	test('no song length, no outro', () => {
		expect(gapsOf(lines, 0).some((g) => g.next === lines.length)).toBe(false);
	});

	test('unsynced lyrics (every time 0 in the doc) have no gaps, not a song-long outro', () => {
		const unsynced = [
			{ start: 0, end: 0 },
			{ start: 0, end: 0 }
		];
		expect(gapsOf(unsynced, 200)).toEqual([]);
		expect(gapsOf([], 200)).toEqual([]);
	});

	test('a skip needs 12 s: the 9 s break shows Instrumental but no Skip', () => {
		expect(SKIP_GAP_SEC).toBe(12);
		expect(skipGap(lines, 120, 0)).toEqual({ next: 0, from: 0, to: 30 });
		expect(skipGap(lines, 120, 2)).toEqual({ next: 2, from: 50, to: 64 });
		expect(skipGap(lines, 120, 3)).toBeNull();
		expect(skipGap(lines, 120, 4)).toEqual({ next: 4, from: 100, to: 120 });
		expect(skipGap(lines, 120, 1)).toBeNull();
	});

	test('the phone shows Skip while more than 7 s is left; the server takes it while more than 5 s is', () => {
		const solo = skipGap(lines, 120, 2)!;
		expect([SKIP_SHOWN_SEC, SKIP_TAKEN_SEC]).toEqual([7, 5]);
		expect(inGap(solo, 49.9, SKIP_TAKEN_SEC)).toBe(false);
		expect(inGap(solo, 50, SKIP_TAKEN_SEC)).toBe(true);
		expect(inGap(solo, 56.9, SKIP_SHOWN_SEC)).toBe(true);
		expect(inGap(solo, 57, SKIP_SHOWN_SEC)).toBe(false);
		expect(inGap(solo, 58.9, SKIP_TAKEN_SEC)).toBe(true);
		expect(inGap(solo, 59, SKIP_TAKEN_SEC)).toBe(false);
	});
});

describe('where a skip lands', () => {
	const solo = { next: 2, from: 50, to: 64 };

	test('4 s before the next line with no beat to snap to', () => {
		expect(skipLanding(solo)).toBe(60);
		expect(skipLanding(solo, [10_000, 61_000])).toBe(60);
	});

	test('moved back to the latest onset within 1 s before that', () => {
		expect(skipLanding(solo, [58_000, 59_200, 59_600, 60_000.5])).toBe(59.6);
		expect(skipLanding(solo, [58_999, 60_500])).toBe(60);
		expect(skipLanding(solo, [59_000])).toBe(59);
	});

	test('never before the gap starts', () => {
		expect(skipLanding({ next: 0, from: 0, to: 3 })).toBe(0);
	});
});

describe('the lines of a LyricDoc', () => {
	const doc: LyricDoc = {
		songId: 's1',
		version: 1,
		lines: [
			{
				startMs: 30_000,
				endMs: 39_000,
				text: 'one two',
				part: null,
				words: [
					{ startMs: 30_000, endMs: 34_000, text: 'one' },
					{ startMs: 35_000, endMs: 40_000, text: 'two' }
				]
			},
			// A line timed whole (#5514): swept across its own span.
			{ startMs: 44_000, endMs: 50_000, text: 'swept', part: null, words: [] },
			// A line with neither words nor a span can't be sung along, so it is no line.
			{ startMs: 51_000, endMs: 51_000, text: 'untimed', part: null, words: [] },
			{
				startMs: 64_000,
				endMs: 70_000,
				text: 'three',
				part: null,
				words: [{ startMs: 64_000, endMs: 70_000, text: 'three' }]
			}
		]
	};

	test('are the TV’s built lines: same starts and ends, the same lines kept', () => {
		const built = buildLines(lyricsOfDoc(doc), false).map((l) => ({ start: l.start, end: l.end }));
		expect(spansOf(doc)).toEqual(built);
		expect(spansOf(doc)).toEqual([
			{ start: 30, end: 40 },
			{ start: 44, end: 50 },
			{ start: 64, end: 70 }
		]);
	});
});
