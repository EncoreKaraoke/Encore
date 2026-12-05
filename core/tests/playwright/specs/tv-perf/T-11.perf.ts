// T-11 §11 (TVS-38): the card's 10 s at base, at both CPU rates: 0 long tasks, 0 frames over 50 ms, median 60 fps,
// p5 55 fps, no layout in rAF. The hum runs on the compositor throughout.
// shortcut: the `glow-flicker` extra's own trace (extras/glow-flicker.perf.ts) comes with that extra (ENC-TVX).
import { test, expect } from '../../world/fixtures';
import { tvPerf, TV_RATES } from '../../world/tv';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

for (const rate of TV_RATES)
	test(`T-11 the night so far over 10 s at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
		test.setTimeout(90_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'duet', state: 'T-11', motion: 'no-preference' });
		try {
			await expect(tv.root).toHaveAttribute('data-screen', 'T-11');
			expect(await tvPerf(tv.page, { seconds: 10, rate, state: 'T-11', testInfo })).toEqual([]);
		} finally {
			await tv.close();
		}
	});
