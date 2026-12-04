// THE TOP BAR ON THE LAST TWO PAGES (#1466): the error page wears PageHeader with its back arrow, and the join landing
// wears Sing's own PhoneHeader with the name end empty, so joining moves nothing in the header. Frames at 390x844,
// 320x568 and 320 with 200% text; `SHOT_OUT=<dir>` writes them there.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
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

const headBox = (page: Page) => page.locator('header').first().boundingBox();
const brandBox = (page: Page) => page.locator('header .brand').first().boundingBox();

for (const s of SIZES) {
	test(`the 404 page at ${s.tag}: a top bar with its way back, and the link`, async ({ world, browser }, testInfo) => {
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: { width: s.width, height: s.height } });
		const page = await ctx.newPage();
		expect((await page.goto('/no-such-page'))?.status()).toBe(404);
		await expect(page.getByRole('link', { name: 'Back to the room' })).toBeVisible();
		await shot(page, testInfo, `error-404-${s.tag}`, s.big);
		expect.soft(await page.getByRole('link', { name: 'Back to the room' }).count()).toBeGreaterThan(0);
		await expect.soft(page.locator('header').getByRole('heading', { level: 1 })).toHaveText('Not found');
		await ctx.close();
	});

	test(`the join landing at ${s.tag}: Sing's top bar, which joining does not move`, async ({
		world,
		browser
	}, testInfo) => {
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: { width: s.width, height: s.height } });
		const guest = await ctx.newPage();
		await guest.goto('/');
		await expect(guest.locator(SEL.joinColumn)).toBeVisible();
		await shot(guest, testInfo, `join-code-${s.tag}`, s.big);
		const codeHead = await headBox(guest);
		const codeBrand = await brandBox(guest);
		await guest.goto(`/?room=${encodeURIComponent(world.code)}`);
		await expect(guest.getByRole('button', { name: SEL.submit })).toBeVisible({ timeout: 10_000 });
		await shot(guest, testInfo, `join-name-${s.tag}`, s.big);
		const nameHead = await headBox(guest);
		const nameBrand = await brandBox(guest);
		await ctx.close();

		const phone = await world.openPhone(`Top${s.tag}`);
		await phone.setViewportSize({ width: s.width, height: s.height });
		await phone.goto('/');
		await expect(phone.locator(SEL.findBox)).toBeVisible();
		await shot(phone, testInfo, `sing-joined-${s.tag}`, s.big);
		const singHead = await headBox(phone);
		const singBrand = await brandBox(phone);
		// The wordmark sits where Sing's does on both join steps, and so does the bar. At 200% text a name wraps to a
		// second row under it once there is one, which an empty name end has no reason to reserve.
		for (const brand of [codeBrand, nameBrand]) expect.soft(brand).toEqual(singBrand);
		for (const head of [codeHead, nameHead]) {
			expect.soft(head?.y).toBe(singHead?.y);
			if (!s.big) expect.soft(head?.height).toBe(singHead?.height);
		}
	});
}
