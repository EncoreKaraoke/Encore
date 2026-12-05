// T-15 §11 (TVS-38): 10 s shut out at base, at both CPU rates: 0 long tasks, 0 frames over 50 ms, median 60 fps,
// p5 55 fps. Nothing moves, so the page schedules no frames.
// shortcut: TVS-42's 10-minute heap hold waits for the heap harness (ENC-TVP).
import { test, expect } from '../../world/fixtures';
import { tvPerf, TV_RATES } from '../../world/tv';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

for (const rate of TV_RATES)
	test(`T-15 shut out over 10 s at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
		test.setTimeout(90_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd8', overrides: { screen: 'removed' } });
		try {
			await expect(tv.root).toHaveAttribute('data-screen', 'T-15');
			expect(await tvPerf(tv.page, { seconds: 10, rate, state: 'T-15', testInfo })).toEqual([]);
		} finally {
			await tv.close();
		}
	});
