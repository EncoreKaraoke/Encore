// THE TOP BAR ON THE 404 PAGE (#1466): the old error page, still /tv's, wears PageHeader's back arrow. Frames at 390x844,
// 320x568 and 320 with 200% text; `SHOT_OUT=<dir>` writes them there.
import { test, expect } from '../../world/fixtures';
import type { Page, TestInfo } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SIZES = [
	{ tag: '390', width: 390, height: 844, big: false },
	{ tag: '320', width: 320, height: 568, big: false },
	{ tag: '320-200', width: 320, height: 568, big: true }
];

async function shot(page: Page, testInfo: TestInfo, name: string, big: boolean): Promise<void> {
	if (big) {
		await page.evaluate(() => document.documentElement.style.setProperty('font-size', '32px'));
		await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('32px');
	}
	const out = process.env.SHOT_OUT ?? testInfo.outputDir;
	mkdirSync(out, { recursive: true });
	await page.evaluate(() => document.fonts.ready.then(() => true));
	const path = join(out, `${name}.png`);
	await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
	await testInfo.attach(`${name}.png`, { path, contentType: 'image/png' });
}

for (const s of SIZES) {
	test(`the 404 page at ${s.tag}: a top bar with its way back, and the link`, async ({ world, browser }, testInfo) => {
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: { width: s.width, height: s.height } });
		const page = await ctx.newPage();
		expect((await page.goto('/tv/no-such-page'))?.status()).toBe(404);
		await expect(page.getByRole('link', { name: 'Back to the room' })).toBeVisible();
		await shot(page, testInfo, `error-404-${s.tag}`, s.big);
		expect.soft(await page.getByRole('link', { name: 'Back to the room' }).count()).toBeGreaterThan(0);
		await expect.soft(page.locator('header').getByRole('heading', { level: 1 })).toHaveText('Not found');
		await ctx.close();
	});
	// The old join landing's top bar went with it (ENC-JOIN-090): G-01 and G-02 are full-screen moments with their own.
}
