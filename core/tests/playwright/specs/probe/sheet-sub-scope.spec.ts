// C9 ResponsiveSheet's subtitle style stays inside the sheet. Before, the rule was global: once any sheet's CSS had
// loaded, every `.sub` on the page (the drawer's song card, Crate, All crates, See all, Ready tonight) took its padding.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import { endNightConfirm } from '../../world/exits';

/** The padding a page's own `.sub` computes to, outside any sheet. */
const padOf = (page: Page, sel: string) =>
	page
		.locator(sel)
		.first()
		.evaluate((el) => {
			const s = getComputedStyle(el);
			return `${s.paddingTop} ${s.paddingRight} ${s.paddingBottom} ${s.paddingLeft}`;
		});

test.describe('previewed', () => {
	test("once a sheet has opened, a page's own .sub keeps its own padding", async ({ world }) => {
		const page = await world.openPhone('Sam');
		// The Room sheet's End the night asks in a C9 sheet (S-06): its CSS is on the page from here on (no reload
		// below). Back closes the Room sheet, then leaves Now for Discover.
		const confirm = await endNightConfirm(page);
		await confirm.getByRole('button', { name: en.state.cancel }).click();
		await expect(confirm).toHaveCount(0);
		await page.goBack();
		await expect(page.locator('[data-room-sheet]')).toHaveCount(0);
		await page.goBack();
		await expect(page).toHaveURL(/\/$/);
		// A bare `.sub` outside any sheet and any page's own styles: a leaked global rule would still reach it.
		await page.evaluate(() => {
			const p = document.createElement('p');
			p.className = 'sub';
			p.dataset.probe = 'sub';
			p.textContent = 'A page subtitle';
			document.body.append(p);
		});
		expect(await padOf(page, '[data-probe="sub"]')).toBe('0px 0px 0px 0px');
		// The drawer's song card, the screen the leak indented.
		await page.locator('[data-region="nowbar"]').getByRole('button').first().click();
		const card = page.locator('[data-region="song-card"]');
		await expect(card).toBeVisible();
		// An empty room's card has no subtitle of its own since #4079 (only "Up next"), so it gets one, as the page did.
		await card.evaluate((el) => {
			if (el.querySelector('.sub')) return;
			const p = document.createElement('p');
			p.className = 'sub';
			p.textContent = 'A card subtitle';
			el.append(p);
		});
		await expect(card.locator('.sub').first()).toBeVisible();
		await page.screenshot({ path: test.info().outputPath('drawer.png') });
		expect(await padOf(page, '[data-region="song-card"] .sub')).toBe('0px 0px 0px 0px');
	});
});
