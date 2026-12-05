// TVS-28b: the one flourish slot. Get ready's brighten is must-show; the hype-meter's flare outranks a chip and yields
// to the brighten; a chip waits for both.
import { expect, test } from 'bun:test';
import { flourish } from '$lib/tv/frame';

test('the flare ends a chip in flight; the chip waits while the flare runs', () => {
	let chipEnded = false;
	expect(flourish.ask(1440, () => (chipEnded = true), 1_000)).toBe(true);
	flourish.take(1500, () => {}, 1_100);
	expect(chipEnded).toBe(true);
	expect(flourish.ask(1440, () => {}, 1_200)).toBe(false);
	expect(flourish.mustShow(1_200)).toBe(false);
	expect(flourish.waitMs(1_200)).toBe(1400);
});

test('the brighten is must-show while it runs, and a brighten mid-flare ends the flare', () => {
	let flareEnded = false;
	flourish.take(1500, () => (flareEnded = true), 10_000);
	flourish.take(1300, null, 10_500);
	expect(flareEnded).toBe(true);
	expect(flourish.mustShow(10_600)).toBe(true);
	expect(flourish.mustShow(11_800)).toBe(false);
});

test('a flare that finishes releases the slot; a stale release does nothing', () => {
	const end = () => {};
	flourish.take(1500, end, 20_000);
	flourish.release(() => {});
	expect(flourish.waitMs(20_100)).toBe(1400);
	flourish.release(end);
	expect(flourish.waitMs(20_100)).toBe(0);
});
