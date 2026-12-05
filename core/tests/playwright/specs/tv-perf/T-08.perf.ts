// T-08 §11 (TVS-38): 10 s from the entry to the test screen at base, the tone and the ring's pulse, then the screen at
// rest, at both CPU rates: 0 long tasks, 0 frames over 50 ms, median 60 fps, p5 55 fps, no layout in rAF.
import { test, expect } from '../../world/fixtures';
import { tvPerf, TV_RATES } from '../../world/tv';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

for (const rate of TV_RATES)
	test(`T-08 the tone and its pulse over 10 s at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
		test.setTimeout(90_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', state: 'T-01', motion: 'no-preference' });
		try {
			// The entry comes just after the trace starts: the tone plays and the ring pulses inside it.
			const entry = (async () => {
				await tv.page.waitForTimeout(500);
				await tv.load('doors', 'T-08');
			})();
			const failures = await tvPerf(tv.page, { seconds: 10, rate, state: 'T-08-tone', testInfo });
			await entry;
			await expect(tv.page.locator('.test .ring')).toBeVisible();
			expect(failures).toEqual([]);
		} finally {
			await tv.close();
		}
	});
