// G-24 §3.3: the singing playhead and the lyric card's two lines.
import { expect, test } from 'bun:test';
import { lineWords, lyricAt, positionAt, turnLyricsUrl } from '$lib/client/turn/singing';
import type { LyricLine } from '$lib/contract/state';

const T0 = Date.parse('2026-12-05T22:00:00Z');
const at = new Date(T0).toISOString();

test('the playhead moves while playing, holds while paused, and stops at the song’s end', () => {
	const now = { state: 'playing' as const, positionSec: 60, positionAt: at, durationSec: 200 };
	expect(positionAt(now, T0 + 2_500)).toBe(62.5);
	expect(positionAt({ ...now, state: 'paused' }, T0 + 2_500)).toBe(60);
	expect(positionAt({ ...now, state: 'instrumental' }, T0 + 1_000)).toBe(61);
	expect(positionAt(now, T0 + 500_000)).toBe(200);
	expect(positionAt(now, T0 - 5_000)).toBe(60);
});

const line = (text: string, startMs: number, endMs: number): LyricLine => ({
	text,
	startMs,
	endMs,
	words: [],
	part: null
});
const lines = [line('one', 10_000, 14_000), line('two', 15_000, 19_000), line('three', 20_000, 20_000)];

test('the card shows the line that has started and the next; before the first, the first is next', () => {
	expect(lyricAt(lines, 5)).toEqual({ index: -1, current: null, next: lines[0]! });
	expect(lyricAt(lines, 12)).toEqual({ index: 0, current: lines[0]!, next: lines[1]! });
	// Past its end, a line stays the sung one until the next starts.
	expect(lyricAt(lines, 14.5)).toMatchObject({ index: 0, current: lines[0] });
	expect(lyricAt(lines, 25)).toEqual({ index: 2, current: lines[2]!, next: null });
	expect(lyricAt([], 25)).toEqual({ index: -1, current: null, next: null });
});

test('#3694: a line’s words in seconds for its word-timed wipe; with none timed, one word over the line', () => {
	const sung: LyricLine = {
		...line('Hold the note', 10_000, 14_000),
		words: [
			{ startMs: 10_000, endMs: 11_000, text: 'Hold' },
			{ startMs: 11_000, endMs: 12_500, text: 'the' },
			{ startMs: Number.NaN, endMs: 13_000, text: 'lost' },
			{ startMs: 12_500, endMs: 14_000, text: 'note' }
		]
	};
	expect(lineWords(sung)).toEqual([
		{ word: 'Hold', start: 10, end: 11 },
		{ word: 'the', start: 11, end: 12.5 },
		{ word: 'note', start: 12.5, end: 14 }
	]);
	expect(lineWords(lines[0]!)).toEqual([{ word: 'one', start: 10, end: 14 }]);
});

test('the lyrics come from the turn’s own document, as the TV reads it', () => {
	expect(turnLyricsUrl('turn sam/1')).toBe('/api/tv/turns/turn%20sam%2F1/lyrics');
});
