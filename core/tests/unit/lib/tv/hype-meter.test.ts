// ENC-TVX-105 (D-48 `hype-meter`): the meter fills with new cheers, falls over ~4 s, and flares once per 20 s at full.
import { expect, test } from 'bun:test';
import type { ReactionBurst } from '$lib/contract';
import { createHype, FLARE_COOLDOWN_MS, HYPE_DECAY_MS, HYPE_FULL } from '$lib/tv/extras/hype-meter/level';

const burst = (i: number): ReactionBurst => ({
	kind: 'clap',
	by: { singerId: `p${i}` },
	at: new Date(Date.UTC(2026, 11, 5, 22, 0, 0, i)).toISOString()
});
const wave = (from: number, n: number) => Array.from({ length: n }, (_, i) => burst(from + i));

test('each new cheer adds to the level; the same bursts in a later delta add nothing', () => {
	const h = createHype();
	h.offer(wave(0, 3), 0);
	expect(h.level(0)).toBeCloseTo(3 / HYPE_FULL);
	h.offer(wave(0, 3), 0);
	expect(h.level(0)).toBeCloseTo(3 / HYPE_FULL);
});

test('full is capped at 1 and falls back to empty over the decay', () => {
	const h = createHype();
	h.offer(wave(0, HYPE_FULL * 2), 0);
	expect(h.level(0)).toBe(1);
	expect(h.level(HYPE_DECAY_MS / 2)).toBeCloseTo(0.5);
	expect(h.level(HYPE_DECAY_MS + 1)).toBe(0);
});

test('a full meter flares once, not again inside the cooldown, and again after it', () => {
	const h = createHype();
	h.offer(wave(0, HYPE_FULL), 0);
	expect(h.flare(0)).toBe(true);
	expect(h.flare(10)).toBe(false);
	h.offer(wave(100, HYPE_FULL), 5_000);
	expect(h.flare(5_000)).toBe(false);
	h.offer(wave(200, HYPE_FULL), FLARE_COOLDOWN_MS + 1);
	expect(h.flare(FLARE_COOLDOWN_MS + 1)).toBe(true);
});

test('a meter that touched full flares at the next look, though it has begun to fall', () => {
	const h = createHype();
	h.offer(wave(0, HYPE_FULL), 0);
	expect(h.level(250)).toBeLessThan(1);
	expect(h.flare(250)).toBe(true);
});

test('not full, no flare; the bursts the screen painted with count for nothing', () => {
	const painted = wave(0, HYPE_FULL);
	const h = createHype(painted);
	h.offer(painted, 0);
	expect(h.level(0)).toBe(0);
	h.offer(wave(50, HYPE_FULL - 1), 0);
	expect(h.flare(0)).toBe(false);
});
