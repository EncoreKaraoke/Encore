// ENC-TVF-006 (DL-OWN-03): the base tier meets 04 §8 at both rates while the D-pad is pressed: the focus rule's
// keydown listener and its MutationObserver add no long task and no frame over 50 ms.
import { test, expect } from '../../world/fixtures';
import { tvBudget, tvPerf, TV_RATES, TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

for (const rate of TV_RATES)
	test(`D-pad presses at ${rate}× CPU: 0 long tasks, 0 frames over 50 ms, 60 fps, budgets hold`, async ({
		world,
		browser
	}, testInfo) => {
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
		try {
			const page = await ctx.newPage();
			await page.addInitScript(soundOn);
			await page.goto('/tv?ui=next');
			await expect(page.locator('[data-ui="enc-tv"]')).toHaveAttribute('data-connection', 'online');
			// A press every 200 ms through the whole trace, as a remote held on an arrow.
			await page.evaluate(() => {
				const keys = ['ArrowDown', 'ArrowRight', 'Enter', 'ArrowUp', 'ArrowLeft'];
				let i = 0;
				setInterval(() => {
					document.dispatchEvent(new KeyboardEvent('keydown', { key: keys[i++ % keys.length], bubbles: true }));
				}, 200);
			});
			expect(await tvPerf(page, { seconds: 5, rate, state: 'focus', testInfo })).toEqual([]);
			expect(await tvBudget(page)).toEqual([]);
		} finally {
			await ctx.close();
		}
	});
