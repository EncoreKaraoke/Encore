import { expect, test } from 'bun:test';
import { SWIPE_PX, swipeDirection } from '$lib/ui/swipe';

test('a swipe is a mostly vertical move of at least 32 px; shorter is a tap, sideways is nothing', () => {
	expect(swipeDirection(-SWIPE_PX)).toBe('up');
	expect(swipeDirection(-200, 40)).toBe('up');
	expect(swipeDirection(120)).toBe('down');
	expect(swipeDirection(-(SWIPE_PX - 1))).toBeNull();
	expect(swipeDirection(-60, 90)).toBeNull();
	expect(swipeDirection(0)).toBeNull();
});
