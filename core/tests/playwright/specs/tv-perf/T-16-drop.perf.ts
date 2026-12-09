// T-16 §11 perf (TVS-38) on the room's real path: the TV on the lobby loses the box, shows T-16 after 3 s, and gets it
// back: resync, the lobby, and "Connected again" for 2 s. T-16.perf.ts holds T-16 on a fixture; this one runs a real
// room, so it also covers the way in and the way out. Both CPU rates: 0 long tasks, 0 frames over 50 ms, median
// 60 fps, p5 55 fps, no layout in rAF.
import { test, expect } from '../../world/fixtures';
import { tvPerf, TV_DPR, TV_RATES, TV_VIEWPORT } from '../../world/tv';

/** Into the traced window: the drop, then the return once T-16 has rested a few seconds. */
const DROP_AT_MS = 1_000;
const BACK_AT_MS = 9_000;

for (const rate of TV_RATES)
	test(`T-16 as the lobby loses the box and gets it back at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
		test.setTimeout(180_000);
		const ctx = await browser.newContext({
			viewport: TV_VIEWPORT,
			deviceScaleFactor: TV_DPR,
			baseURL: world.baseURL,
			reducedMotion: 'no-preference'
		});
		try {
			await world.becomeHost(await world.openPhone('Alex'));
			// The room's screen: T-16 shows on any role, the main TV's here.
			await ctx.addCookies([world.tvCookie]);
			const page = await ctx.newPage();
			await page.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
			// T-07, when headless Chromium leaves the sound context suspended (the world's openTv does the same press).
			const t07 = page.locator('[data-screen="T-07"] button');
			if (
				await t07.waitFor({ timeout: 1_500 }).then(
					() => true,
					() => false
				)
			)
				await t07.click();
			const scene = page.locator('main.scene');
			await expect(scene).toHaveAttribute('data-screen', /^T-0[12]$/, { timeout: 30_000 });
			const dropAndBack = async () => {
				const start = Date.now();
				await page.waitForTimeout(DROP_AT_MS);
				await ctx.setOffline(true);
				await expect(scene).toHaveAttribute('data-screen', 'T-16', { timeout: 6_000 });
				await page.waitForTimeout(Math.max(0, start + BACK_AT_MS - Date.now()));
				await ctx.setOffline(false);
				await expect(page.locator('.band[data-band="back"]')).toBeVisible({ timeout: 10_000 });
				await expect(scene).toHaveAttribute('data-screen', /^T-0[12]$/);
			};
			const failures = await tvPerf(page, { seconds: 16, rate, state: 'T-16-drop', testInfo, during: dropAndBack });
			expect(failures, failures.join('\n')).toEqual([]);
		} finally {
			await ctx.close();
		}
	});
