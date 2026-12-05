// T-16 §11.8 (TVS-38): 30 s offline at base, at both CPU rates: 0 long tasks, 0 frames over 50 ms, median 60 fps,
// p5 55 fps, frame.ts holding only the 1 Hz retry tick.
// shortcut: TVS-42's 10-minute heap hold waits for the heap harness (ENC-TVP).
import { test, expect } from '../../world/fixtures';
import { tvPerf, TV_RATES } from '../../world/tv';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

for (const rate of TV_RATES)
	test(`T-16 offline over 30 s at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
		test.setTimeout(120_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'jo', state: 'T-02', motion: 'no-preference' });
		try {
			await tv.ctx.setOffline(true);
			await expect(tv.root).toHaveAttribute('data-screen', 'T-16', { timeout: 6_000 });
			expect(await tvPerf(tv.page, { seconds: 30, rate, state: 'T-16', testInfo })).toEqual([]);
		} finally {
			await tv.close();
		}
	});
