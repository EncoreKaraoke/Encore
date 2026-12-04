// ENC-TVF-002 (DL-OWN-03): the new TV's frame on its own, at base, passes the throttled trace at both rates.
import { test, expect } from '../../world/fixtures';
import { tvPerf, TV_RATES, TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

for (const rate of TV_RATES)
	test(`the frame at ${rate}× CPU: 0 long tasks, 0 frames over 50 ms, 60 fps`, async ({ world, browser }, testInfo) => {
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
		try {
			const page = await ctx.newPage();
			await page.addInitScript(soundOn);
			await page.goto('/tv?ui=next');
			await expect(page.locator('[data-ui="enc-tv"]')).toHaveAttribute('data-connection', 'online');
			expect(await tvPerf(page, { seconds: 5, rate, state: 'frame', testInfo })).toEqual([]);
		} finally {
			await ctx.close();
		}
	});
