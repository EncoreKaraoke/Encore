import { expect, test } from 'bun:test';
import { hm, lateMinStep, peakPatch } from '$lib/client/room/phases';

test('C-07: phase times read as a 24-hour clock, past midnight wrapping round', () => {
	expect(hm(1320)).toBe('22:00');
	expect(hm(1470)).toBe('00:30');
	expect(hm(1560)).toBe('02:00');
	expect(hm(0)).toBe('00:00');
});

test('C-07-AT-06: late night stays an hour after peak, and never past 03:00', () => {
	expect(peakPatch(1350, 1470)).toEqual({ phasePeakAt: 1350 });
	// Peak at 23:30 leaves late night at 00:30, which is an hour on: unchanged.
	expect(peakPatch(1410, 1470)).toEqual({ phasePeakAt: 1410 });
	// Peak at 00:00 pushes late night to 01:00.
	expect(peakPatch(1440, 1470)).toEqual({ phasePeakAt: 1440, phaseLateAt: 1500 });
	// Peak at its 02:00 ceiling: late night at its 03:00 one.
	expect(peakPatch(1560, 1470)).toEqual({ phasePeakAt: 1560, phaseLateAt: 1620 });
	expect(lateMinStep(1320)).toBe(46);
});
