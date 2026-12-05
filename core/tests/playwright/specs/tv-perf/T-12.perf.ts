// T-12 §11 (TVS-38, TVS-42): the whole 30 s reel at the finale, six cards and five fades, at both CPU rates: 0 long
// tasks, 0 frames over 50 ms, median 60 fps, p5 55 fps, no layout in rAF; the heap after the last card within 2 MB of
// the first card's, and one card in the DOM once the fades are done.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { tvPerf, TV_RATES } from '../../world/tv';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

/** The JS heap in use after a full collection, bytes. */
async function heap(page: Page): Promise<number> {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('HeapProfiler.collectGarbage');
	const { usedSize } = (await cdp.send('Runtime.getHeapUsage')) as { usedSize: number };
	await cdp.detach();
	return usedSize;
}

for (const rate of TV_RATES)
	test(`T-12 the reel over 30 s at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
		test.setTimeout(120_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'finale', state: 'T-12', motion: 'no-preference' });
		try {
			await tv.load('finale', 'T-12');
			await expect(tv.page.locator('.pips span')).toHaveText('1 of 6');
			const first = await heap(tv.page);
			const failures = await tvPerf(tv.page, { seconds: 30, rate, state: 'T-12-reel', testInfo });
			await expect(tv.page.locator('.pips span')).toHaveText('6 of 6');
			await expect(tv.page.locator('.card')).toHaveCount(1);
			const last = await heap(tv.page);
			expect(failures).toEqual([]);
			expect(last - first, `heap grew ${last - first} bytes over the reel`).toBeLessThan(2 * 1024 * 1024);
		} finally {
			await tv.close();
		}
	});
