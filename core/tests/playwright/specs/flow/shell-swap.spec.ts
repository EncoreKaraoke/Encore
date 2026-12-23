// ENC-NGF-001 on an ENCORE_FIXTURES=1 build: the (client) hub mounts PhoneShell under 37.5em and WideShell's canvas
// from it (ENC-NGW-001 moved the split from 64em; AT-W-35). AT-F-01 is every other flow spec passing on the phone shell;
// this one is AT-F-02, and AT-W-01's resize.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';

/** The phone scrolls the window; the canvas, its centre column. A scroll's event comes in the next frame, before its
 *  rAF: wait for it, as a hand's scroll is long done by a rotate, or a resize in the same frame beats it. */
const scrolled = (page: Page, to?: number) =>
	page.evaluate(async (to) => {
		const el = document.querySelector('.enc-canvas > .enc-shell-page') ?? document.documentElement;
		if (to !== undefined) {
			el.scrollTop = to;
			await new Promise(requestAnimationFrame);
		}
		return el.scrollTop;
	}, to);

test('AT-F-02: resizing across 37.5em swaps the shells and keeps the route and party state', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 390, height: 800 });
	await page.goto('/?at=arrive&state=joined');
	const shelves = page.locator('[data-shelf]');
	await expect(shelves.first()).toBeVisible({ timeout: 15_000 });
	await expect(page.locator('[data-shell="phone"]')).toHaveCount(1);
	const url = page.url();
	const shelf = await shelves.first().getAttribute('data-shelf');
	// The same document all along: a reload would drop this, and the party store with it.
	await page.evaluate(() => ((window as unknown as { swapMark: number }).swapMark = 1));

	for (const [width, shell, lead] of [
		[1280, 'wide', '[data-region="top-band"]'],
		[390, 'phone', '[data-region="nowbar"] [data-region="nav"]']
	] as const) {
		// A tablet's rotate: the place on the page comes along (the swap remounts the page column).
		expect(await scrolled(page, 300)).toBe(300);
		await page.setViewportSize({ width, height: 800 });
		await expect(page.locator(`[data-shell="${shell}"]`)).toHaveCount(1);
		await expect.poll(() => scrolled(page)).toBeGreaterThan(200);
		await expect(page.locator('[data-shell]')).toHaveCount(1);
		await expect(page.locator(lead)).toBeVisible();
		await expect(page.locator(`[data-shelf="${shelf}"]`)).toBeAttached();
		expect(page.url()).toBe(url);
		expect(await page.evaluate(() => (window as unknown as { swapMark?: number }).swapMark)).toBe(1);
	}
});
