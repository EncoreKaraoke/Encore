import { describe, expect, test } from 'bun:test';
import { AFTER_SONG_MS, afterSongLeft, burstCount, burstOf } from '$lib/tv/between/burst';

describe("Between's after-song burst (AT-TV-07)", () => {
	test('min(32, 8 + total ÷ 10) icons: 23 throws 10, 312 throws 32', () => {
		expect(burstCount(23)).toBe(10);
		expect(burstCount(312)).toBe(32);
		expect(burstCount(1)).toBe(8);
		expect(burstOf(0)).toEqual([]);
		expect(burstOf(23)).toHaveLength(10);
	});

	test('the same total draws the same burst, all four kinds, every start inside 300 ms', () => {
		const a = burstOf(312);
		expect(burstOf(312)).toEqual(a);
		expect(new Set(a.map((b) => b.kind))).toEqual(new Set(['clap', 'love', 'fire', 'star']));
		for (const b of a) {
			expect(b.delayMs).toBeGreaterThanOrEqual(0);
			expect(b.delayMs).toBeLessThan(300);
		}
	});

	test('the moment lasts ~3 s from the end, and a skipped song has none', () => {
		const end = Date.parse('2026-12-24T22:00:00Z');
		const last = { endedAt: new Date(end).toISOString(), skipped: false };
		expect(afterSongLeft(last, end + 1_000)).toBe(AFTER_SONG_MS - 1_000);
		expect(afterSongLeft(last, end + AFTER_SONG_MS)).toBeNull();
		expect(afterSongLeft({ ...last, skipped: true }, end)).toBeNull();
		expect(afterSongLeft(undefined, end)).toBeNull();
	});
});
