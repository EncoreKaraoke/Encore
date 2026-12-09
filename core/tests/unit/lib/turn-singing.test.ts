// G-24 §3.3: the lyric card's two lines (the playhead is lib/playhead's, tested there).
import { expect, test } from 'bun:test';
import { fillWords, lyricAt, nextReadMs, turnLyricsUrl } from '$lib/client/turn/singing';
import type { LyricLine } from '$lib/contract/state';

const line = (text: string, startMs: number, endMs: number): LyricLine => ({
	text,
	startMs,
	endMs,
	words: [],
	part: null
});
const lines = [line('one', 10_000, 14_000), line('two', 15_000, 19_000), line('three', 20_000, 20_000)];

test('the card shows the line that has started and the next; before the first, the first is next', () => {
	expect(lyricAt(lines, 5)).toEqual({ current: null, next: lines[0]! });
	expect(lyricAt(lines, 12)).toEqual({ current: lines[0]!, next: lines[1]! });
	// Past its end, a line stays the sung one (and lit) until the next starts.
	expect(lyricAt(lines, 14.5)).toEqual({ current: lines[0]!, next: lines[1]! });
	expect(lyricAt(lines, 25)).toEqual({ current: lines[2]!, next: null });
	expect(lyricAt([], 25)).toEqual({ current: null, next: null });
});

test('the clock is read again when the next line starts or the time shows a new second, whichever is first', () => {
	// The time shows 0:12 until 13 s.
	expect(nextReadMs(lines, 12.3)).toBeCloseTo(700);
	// The next line starts before the next second: the card changes on it, not up to a tick late.
	const late = [line('one', 10_000, 14_000), line('two', 15_400, 19_000)];
	expect(nextReadMs(late, 15.1)).toBeCloseTo(300);
	expect(nextReadMs(late, 15.4)).toBeCloseTo(600);
	// Before the first line, and past the last: only the second.
	expect(nextReadMs(lines, 9.9)).toBeCloseTo(100);
	expect(nextReadMs(lines, 25.25)).toBeCloseTo(750);
	expect(nextReadMs([], 3)).toBeCloseTo(1000);
});

test('#3694: the fill runs word by word at the words’ own times, spaced as the line’s text is', () => {
	const timed: LyricLine = {
		...line('Hold the note', 1_000, 3_000),
		words: [
			{ text: 'Hold', startMs: 1_000, endMs: 1_400 },
			{ text: 'the', startMs: 1_500, endMs: 1_700 },
			{ text: 'note', startMs: Number.NaN, endMs: 2_000 },
			{ text: 'now', startMs: 2_200, endMs: 3_000 }
		]
	};
	expect(fillWords(timed)).toEqual([
		{ text: 'Hold', gap: ' ', startMs: 1_000, endMs: 1_400 },
		{ text: 'the', gap: ' ', startMs: 1_500, endMs: 1_700 },
		{ text: 'now', gap: '', startMs: 2_200, endMs: 3_000 }
	]);
	expect(
		fillWords({
			...line('月亮', 0, 800),
			words: [
				{ text: '月', startMs: 0, endMs: 400 },
				{ text: '亮', startMs: 400, endMs: 800 }
			]
		}).map((w) => w.gap)
	).toEqual(['', '']);
	// No timed words: the whole line fills over its own span.
	expect(fillWords(lines[0]!)).toEqual([{ text: 'one', gap: '', startMs: 10_000, endMs: 14_000 }]);
});

test('the lyrics come from the turn’s own document, as the TV reads it', () => {
	expect(turnLyricsUrl('turn sam/1')).toBe('/api/tv/turns/turn%20sam%2F1/lyrics');
});
