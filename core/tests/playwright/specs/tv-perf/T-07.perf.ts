// T-07-AT-09 (TVS-38, TVS-25): the screen idles 10 s at both CPU rates with 0 long tasks and 0 frames over 50 ms, and
// schedules no animation frames at all: it can sit up all night and cost nothing.
import { test, expect } from '../../world/fixtures';
import { tvPerf, TV_RATES } from '../../world/tv';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

for (const rate of TV_RATES)
	test(`T-07 idle 10 s at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
		test.setTimeout(90_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', state: 'T-07', motion: 'no-preference' });
		try {
			await expect(tv.root).toHaveAttribute('data-screen', 'T-07');
			// The scene in has finished before the trace starts.
			await expect.poll(() => tv.page.evaluate(() => document.getAnimations().length), { timeout: 3_000 }).toBe(0);
			const failures = await tvPerf(tv.page, { seconds: 10, rate, state: 'T-07', testInfo });
			expect(failures).toEqual([]);
		} finally {
			await tv.close();
		}
	});
