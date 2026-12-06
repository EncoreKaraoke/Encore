// T-13's progress fill on the real relay (#2863, D-21): a board copy follows the main TV's relayed clock. In step it
// never re-makes its one fill; a clock 600 ms off re-makes it once, from the TV's place, and then it holds (TVS-41).
import { test, expect } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { copyOnRelay, RELAY_SONG } from '../../world/copy-relay';

test.use({
	coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' },
	demoLibrary: [[...DEMO_LIBRARY, RELAY_SONG], { scope: 'test' }]
});

/** Each progress-fill animation the page makes, with the scaleX it starts from, in `window.__fills`. */
function countFills() {
	const w = window as unknown as { __fills: number[] };
	w.__fills = [];
	const animate = Element.prototype.animate;
	Element.prototype.animate = function (this: Element, frames, opts) {
		if (this.classList.contains('fill') && Array.isArray(frames))
			w.__fills.push(Number(/scaleX\(([\d.]+)\)/.exec(String(frames[0]?.transform))?.[1]));
		return animate.call(this, frames, opts);
	};
}

test('the real relay: the board fill holds in step, and is made again once when the clock is 600 ms off', async ({
	browser,
	world
}) => {
	const relay = await copyOnRelay(browser, world, 'board', countFills);
	try {
		const fills = () => relay.page.evaluate(() => (window as unknown as { __fills: number[] }).__fills);
		// The relay is live once the song plays, so its fill is made: a new `now` makes one (the intro's paused one, then
		// the start's), and those are not the clock's to count.
		await expect.poll(async () => (await fills()).length).toBeGreaterThan(0);
		const playing = (await fills()).length;
		// The song's start can take one correction (the TV starts a moment after the room's clock); then, in step, two
		// fps-1 checks in a row pass with nothing past 100 ms to correct.
		let settled = -1;
		for (let i = 0; i < 4 && settled !== (await fills()).length; i++) {
			settled = (await fills()).length;
			await relay.page.waitForTimeout(2_500);
		}
		expect(await fills()).toHaveLength(settled);
		expect(settled - playing, 'one start correction at most').toBeLessThanOrEqual(1);
		expect(settled).toBeLessThanOrEqual(3);
		// 600 ms off: the next check (within a second) re-makes it once, then it holds.
		await relay.shift(-0.6);
		await expect.poll(async () => (await fills()).length, { timeout: 2_500 }).toBe(settled + 1);
		await relay.page.waitForTimeout(2_500);
		expect(await fills()).toHaveLength(settled + 1);
	} finally {
		await relay.close();
	}
});
