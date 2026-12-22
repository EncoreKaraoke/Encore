// ENC-NGF-001 on an ENCORE_FIXTURES=1 build: the (client) hub mounts PhoneShell below 64em and WideShell at 64em
// and up. AT-F-01 is every other flow spec passing on the phone shell; this one is AT-F-02.
import { test, expect } from '../../world/flow-room';

test('AT-F-02: resizing across 64em swaps the shells and keeps the route and party state', async ({ world }) => {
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

	for (const [width, shell] of [
		[1280, 'wide'],
		[390, 'phone']
	] as const) {
		// A tablet's rotate: the place on the page comes along (the swap remounts the page column).
		expect(await page.evaluate(() => (scrollTo(0, 300), scrollY))).toBe(300);
		await page.setViewportSize({ width, height: 800 });
		await expect(page.locator(`[data-shell="${shell}"]`)).toHaveCount(1);
		await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(200);
		await expect(page.locator('[data-shell]')).toHaveCount(1);
		await expect(page.locator('[data-region="nowbar"] [data-region="nav"]')).toBeVisible();
		await expect(page.locator(`[data-shelf="${shelf}"]`)).toBeVisible();
		expect(page.url()).toBe(url);
		expect(await page.evaluate(() => (window as unknown as { swapMark?: number }).swapMark)).toBe(1);
	}
});
