// T-01-AT-10 (TVS-38): the joined state looped for 10 s, a new arrival every 2 s, at both CPU rates: 0 long tasks,
// 0 frames over 50 ms, median 60 fps, p5 55 fps, no layout in rAF.
// shortcut: the `glow-flicker` extra's own trace (extras/glow-flicker.perf.ts) comes with that extra (ENC-TVX).
import { test, expect } from '../../world/fixtures';
import { tvPerf, TV_RATES } from '../../world/tv';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

for (const rate of TV_RATES)
	test(`T-01 joined, looped 10 s at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
		test.setTimeout(90_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', motion: 'no-preference' });
		try {
			await expect(tv.page.locator('.attract')).toHaveAttribute('data-state', 'default', { timeout: 6_000 });
			let stop = false;
			const joins = (async () => {
				// Each load is one more arrival than the last, so each is a join (T-01 §5).
				for (let n = 1; !stop; n++) {
					await tv.load('doors', Array.from({ length: n }, () => 'T-01/joined').join(','));
					await tv.page.waitForTimeout(2_000);
				}
			})();
			const failures = await tvPerf(tv.page, { seconds: 10, rate, state: 'T-01-joined', testInfo });
			stop = true;
			await joins;
			expect(failures).toEqual([]);
		} finally {
			await tv.close();
		}
	});
