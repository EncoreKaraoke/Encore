// The visualizer loop's decision logic, unit-tested where the component's rAF loop cannot be. Its time is the
// song's position on the lyrics' clock (`drawPosition`, tested with the playhead), so a loop re-run cannot reset it.
import { test, expect } from 'bun:test';
import { frameDue, shouldAnimate } from '$lib/tv/visualizer-loop';

test('the first draw is always due; later draws wait for the frame budget', () => {
	expect(frameDue(1000, null, 33)).toBe(true); // nothing drawn yet
	expect(frameDue(1010, 1000, 33)).toBe(false); // only 10ms since last draw, under the ~30fps cap
	expect(frameDue(1040, 1000, 33)).toBe(true); // 40ms >= budget
	expect(frameDue(1033, 1000, 33)).toBe(true); // exactly the budget is due
});

test('the loop animates only when playing and motion is allowed', () => {
	// The reduced-motion / not-playing branch: in either case the component draws exactly ONE still
	// frame and does not schedule the loop.
	expect(shouldAnimate(true, false)).toBe(true);
	expect(shouldAnimate(false, false)).toBe(false); // paused, or between songs — cost nothing
	expect(shouldAnimate(true, true)).toBe(false); // reduced-motion — a still background, not blank
	expect(shouldAnimate(false, true)).toBe(false);
});
