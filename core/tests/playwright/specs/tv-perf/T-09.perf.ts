// T-09 §11.3 (TVS-38): 10 s across phase changes at base, one every 2.5 s, at both CPU rates: 0 long tasks, 0
// frames over 50 ms, median 60 fps, p5 55 fps, no layout in rAF.
// shortcut: the `phase-crossfade` extra's own trace (extras/phase-crossfade.perf.ts) comes with that extra (ENC-TVX).
import { test, expect } from '../../world/fixtures';
import { tvPerf, TV_RATES } from '../../world/tv';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

const ORDER = ['T-09/warmup', 'T-09/peak', 'T-09/late'] as const;

for (const rate of TV_RATES)
	test(`T-09 phase changes over 10 s at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
		test.setTimeout(90_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'arrive', state: ORDER[0], motion: 'no-preference' });
		try {
			await expect(tv.page.locator('.phase')).toBeVisible();
			let stop = false;
			const changes = (async () => {
				for (let i = 1; !stop; i++) {
					await tv.load('arrive', ORDER[i % ORDER.length]);
					await tv.page.waitForTimeout(2_500);
				}
			})();
			const failures = await tvPerf(tv.page, { seconds: 10, rate, state: 'T-09-change', testInfo });
			stop = true;
			await changes;
			expect(failures).toEqual([]);
		} finally {
			await tv.close();
		}
	});
