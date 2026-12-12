// ENC-TVF-002 (TV-01, TV-02, TV-05, TV-06): the new TV's frame at /tv?ui=next, previewed. At 960 × 540 1rem is 16 px,
// every text box sits inside 48→912 × 27→513, no text is under the 20/24 px floor, and the base budgets and paint
// guards hold, at font scale 1 and 1.3.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { paintGuards, setTvScale, tvBudget, tvQuality, TV_SAFE, TV_SCALES, TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';

/** Every text box's rect, for the safe-frame claim. */
const textBoxes = (page: Page) =>
	page.evaluate(() =>
		[...document.querySelectorAll('[data-tv-root] *')]
			.filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()))
			// A box the fit hid (TVS-14) isn't drawn.
			.filter((el) => el.getClientRects().length > 0)
			.map((el) => {
				const r = el.getBoundingClientRect();
				return { text: el.textContent!.trim(), l: r.left, t: r.top, r: r.right, b: r.bottom };
			})
	);

/** A frame, then the task after it: when a TV fit pass (`watchFit`) queued by that frame has run. */
const afterFitTurn = (page: Page) =>
	page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done, 0))));

/** The text boxes once the TV fit has settled after a scale change: two reads a fit turn apart that agree. Read
 *  straight after the scale, the ×1.3 lobby is still unfitted, "Open" 12 px above the screen (#5560). */
async function settledBoxes(page: Page) {
	let last = JSON.stringify(await textBoxes(page));
	for (let i = 0; i < 30; i++) {
		await afterFitTurn(page);
		await afterFitTurn(page);
		const boxes = await textBoxes(page);
		const now = JSON.stringify(boxes);
		if (now === last) return boxes;
		last = now;
	}
	throw new Error('the TV text never settled after the scale change');
}

for (const scale of TV_SCALES)
	test(`TV-01, TV-05, TV-06 at ×${scale}: 1rem = 16 px, text inside 48/27, over the floor; budgets and guards hold`, async ({
		world,
		browser
	}, testInfo) => {
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
		try {
			const page = await ctx.newPage();
			await watchQuality(page);
			await page.addInitScript(soundOn);
			await page.goto('/tv?ui=next');
			await expect(page.locator('main.scene')).toHaveAttribute('data-screen', /^T-\d\d$/);
			await setTvScale(page, scale);
			const rem = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
			expect(rem).toBe(16 * scale);
			const boxes = await settledBoxes(page);
			expect(boxes.length).toBeGreaterThan(0);
			for (const b of boxes) {
				expect(b.l, b.text).toBeGreaterThanOrEqual(TV_SAFE.x - 0.5);
				expect(b.t, b.text).toBeGreaterThanOrEqual(TV_SAFE.y - 0.5);
				expect(b.r, b.text).toBeLessThanOrEqual(TV_VIEWPORT.width - TV_SAFE.x + 0.5);
				expect(b.b, b.text).toBeLessThanOrEqual(TV_VIEWPORT.height - TV_SAFE.y + 0.5);
			}
			expect(await tvQuality(page)).toEqual([]);
			expect(await tvBudget(page)).toEqual([]);
			expect(await paintGuards(page)).toEqual([]);
			await page.screenshot({ path: testInfo.outputPath(`tvf002-frame-960-x${scale}.png`) });
		} finally {
			await ctx.close();
		}
	});
