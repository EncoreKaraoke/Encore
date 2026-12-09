// TVS-28b: the one flourish slot. Get ready's brighten is must-show; the hype-meter's flare outranks a chip and yields
// to the brighten; a chip waits for both.
import { expect, test } from 'bun:test';
import { flourish, laneSlot } from '$lib/tv/frame';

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

// The flare took the slot on a frame's clock and ends on its own timer, which can fire after the slot is up: the
// fountain's next group then flew beside it, 3 in the lane's 2 cheer slots (hype-meter.spec.ts's dense-cheers flake).
test('a holder whose time is up is ended when the next asks, in either slot (#4288)', () => {
	for (const slot of [flourish, laneSlot]) {
		let ended = 0;
		const first = () => void ended++;
		const next = () => {};
		expect(slot.ask(1500, first, 30_000)).toBe(true);
		expect(slot.ask(1440, next, 31_000)).toBe(false);
		expect(ended).toBe(0);
		expect(slot.ask(1440, next, 31_500)).toBe(true);
		expect(ended).toBe(1);
		// The ended holder's own late release no longer frees the slot it lost.
		slot.release(first);
		expect(slot.waitMs(31_600)).toBe(1340);
		slot.release(next);
	}
});
