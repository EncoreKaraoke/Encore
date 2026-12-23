// ENC-NGF-004 (AT-F-06): an anchored popover opens below its ⋯, or above it when it would reach the mini-player.
import { expect, test } from 'bun:test';
import { cssPx, place } from '$lib/components/enc/popover/place';

const view = { width: 390, height: 844 };
const dot = (top: number) => ({ top, bottom: top + 44, right: 374 });

test('a ⋯ high on the screen: the menu opens below it, its right edge on the ⋯', () => {
	expect(place(dot(100), 240, view, 84, 8)).toEqual({ up: false, y: 152, right: 16, max: 844 - 84 - 8 - 144 });
});

test('a ⋯ near the bottom: the menu opens above it, clear of the mini-player', () => {
	// Below would end at 700 + 44 + 8 + 240 = 992, past 844 - 84.
	expect(place(dot(700), 240, view, 84, 8)).toEqual({ up: true, y: 844 - 700 + 8, right: 16, max: 700 - 8 });
});

test('a menu that just fits above the mini-player stays below', () => {
	// A step above and below it: 452 + 8 + 292 + 8 = 760 = 844 - 84.
	expect(place(dot(408), 292, view, 84, 8).up).toBe(false);
	expect(place(dot(409), 292, view, 84, 8).up).toBe(true);
});

test('when neither side fits, the side with more room wins', () => {
	expect(place(dot(200), 900, view, 84, 8).up).toBe(false);
	expect(place(dot(600), 900, view, 84, 8).up).toBe(true);
	// And it is capped to that side's room, so it scrolls there instead of running off the screen.
	expect(place(dot(200), 900, view, 84, 8).max).toBe(844 - 84 - 8 - 244);
	expect(place(dot(600), 900, view, 84, 8).max).toBe(600 - 8);
});

test('a ⋯ past the right edge never pushes the menu off the screen', () => {
	expect(place({ top: 100, bottom: 144, right: 420 }, 200, view, 0, 8).right).toBe(0);
});

test('cssPx reads the --dock-h the shell writes, in rem or px', () => {
	expect(cssPx('5.25rem', 16)).toBe(84);
	expect(cssPx(' 84px', 16)).toBe(84);
	expect(cssPx('', 16)).toBe(0);
	expect(cssPx('0rem', 16)).toBe(0);
});
