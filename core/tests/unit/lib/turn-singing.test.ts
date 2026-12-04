// G-24 §3.3: the singing playhead and the lyric card's two lines.
import { expect, test } from 'bun:test';
import { lyricAt, positionAt, turnLyricsUrl } from '$lib/client/turn/singing';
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
	expect(lyricAt(lines, 5)).toEqual({ current: null, next: lines[0]!, fill: 0 });
	expect(lyricAt(lines, 12)).toEqual({ current: lines[0]!, next: lines[1]!, fill: 0.5 });
	expect(lyricAt(lines, 14.5)).toMatchObject({ current: lines[0], fill: 1 });
	expect(lyricAt(lines, 25)).toEqual({ current: lines[2]!, next: null, fill: 1 });
	expect(lyricAt([], 25)).toEqual({ current: null, next: null, fill: 0 });
});

test('the lyrics come from the turn’s own document, as the TV reads it', () => {
	expect(turnLyricsUrl('turn sam/1')).toBe('/api/tv/turns/turn%20sam%2F1/lyrics');
});
