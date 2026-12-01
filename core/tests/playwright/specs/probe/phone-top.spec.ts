// NOTHING ABOVE THE HEADER (#1607). With a mouse or trackpad, a wheel up at the top of a phone page leaves the page
// where it is: the header stays at the top and the root does not rubber-band, which on desktop Chrome pulled the page
// down under a dark band of canvas. Headless Chromium draws no rubber-band, so the root's `overscroll-behavior-y` is
// the claim, beside the scroll position the wheel leaves. A touch phone keeps its own bounce and pull-to-refresh.
import { test, expect } from '../../world/fixtures';
import type { Page } from '@playwright/test';

const PAGES = ['/', '/queue', '/library', '/settings', '/stats', '/host'];
const SIZES = [
	{ width: 390, height: 844 },
	{ width: 320, height: 568 },
	{ width: 1280, height: 800 }
];

const top = (page: Page) =>
	page.evaluate(() => ({
		y: scrollY,
		header: Math.round(document.querySelector('header')!.getBoundingClientRect().top),
		root: getComputedStyle(document.documentElement).overscrollBehaviorY,
		body: getComputedStyle(document.body).overscrollBehaviorY
	}));

test('#1607 · a mouse or trackpad cannot pull any phone page above its header, at 390, 320 and 1280', async ({
	world
}) => {
	test.setTimeout(120_000);
	const phone = await world.openPhone('Ana');
	await world.becomeHost(phone);
	for (const size of SIZES) {
		await phone.setViewportSize(size);
		for (const path of PAGES) {
			await phone.goto(path);
			await phone.locator('header').first().waitFor();
			const rest = await top(phone);
			await phone.mouse.move(size.width / 2, size.height / 2);
			await phone.mouse.wheel(0, -600);
			await phone.waitForTimeout(200);
			const at = `${path} at ${size.width}`;
			expect(await top(phone), `${at}: a wheel up moves nothing`).toEqual(rest);
			expect(rest.y, `${at}: the page starts at its top`).toBe(0);
			expect([rest.root, rest.body], `${at}: the root does not rubber-band`).toEqual(['none', 'none']);
		}
	}
});

test('#1607 · a touch phone keeps its own bounce and pull-to-refresh', async ({ browser, world }) => {
	const ctx = await browser.newContext({
		viewport: { width: 390, height: 844 },
		hasTouch: true,
		isMobile: true,
		baseURL: world.baseURL
	});
	try {
		const page = await ctx.newPage();
		await page.goto('/');
		await page.locator('.app-shell').waitFor();
		const touch = await page.evaluate(() => ({
			fine: matchMedia('(pointer: fine)').matches,
			root: getComputedStyle(document.documentElement).overscrollBehaviorY
		}));
		expect(touch).toEqual({ fine: false, root: 'auto' });
	} finally {
		await ctx.close();
	}
});
