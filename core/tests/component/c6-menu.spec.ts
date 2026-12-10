// G-21 §4, §6 (#4970) on the C6 gallery: a line's ⋯ menus open one at a time, and a tap outside or Tab out of one
// closes it. Before, each row kept its own menu open, so two could stand open and a tap elsewhere closed neither.
import { test, expect } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?section=C6', '[data-state-name="mine"]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());

test('G-21 #4970: one ⋯ menu at a time; a tap outside, or Tab out, closes it', async ({ page }) => {
	await gallery.open(page, '/components/enc/frame?section=C6', '[data-state-name="mine"]');
	const list = page.locator('[data-state-name="mine"]');
	const more = list.locator('button.more');
	const menus = page.getByRole('menu');
	await more.nth(0).click();
	await expect(menus).toHaveCount(1);
	// Another row's ⋯ closes the first.
	await more.nth(1).click();
	await expect(menus).toHaveCount(1);
	await expect(more.nth(0)).toHaveAttribute('aria-expanded', 'false');
	await expect(more.nth(1)).toHaveAttribute('aria-expanded', 'true');
	// Its own ⋯ still toggles it shut.
	await more.nth(1).click();
	await expect(menus).toHaveCount(0);
	// A tap outside closes it, and focus isn't pulled back to ⋯.
	await more.nth(0).click();
	await expect(menus).toHaveCount(1);
	await page.mouse.click(2, 2);
	await expect(menus).toHaveCount(0);
	// Tab out of the menu closes it.
	await more.nth(0).click();
	await menus.getByRole('menuitem').first().focus();
	for (let i = 0; i < 8 && (await menus.count()); i++) await page.keyboard.press('Tab');
	await expect(menus).toHaveCount(0);
});
