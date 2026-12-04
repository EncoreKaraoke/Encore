// ENC-WIDE-002 (02 C1b, WIDE.md decisions 4 and 9; AR-33, G-19-AT-08): wide, the drawer is a side panel beside the
// page. Opening it adds no history entry and leaves the page usable; moving between places keeps it open; crossing
// the breakpoint keeps it open as the drawer and back. On a real build, previewed.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

const PANEL = 'aside[data-region="side-panel"]';
const NAV = 'nav[aria-label="Main"]';
const lineAndControls = (page: Page) => page.getByRole('button', { name: 'Line and controls' });
const depth = (page: Page) => page.evaluate(() => history.length);

const shot = async (page: Page, name: string) => {
	const dir = process.env.WIDE_SHOTS;
	if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
};

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('opening the panel adds no history entry, the page stays usable, and Playlists keeps it open (AT-08)', async ({
		world
	}) => {
		const page = await world.openPhone('Ana');
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/discover');
		await expect(lineAndControls(page)).toBeVisible();
		const before = await depth(page);
		await lineAndControls(page).click();
		await expect(page.locator(PANEL)).toBeVisible();
		await expect(page).toHaveURL(/\/discover$/);
		expect(await depth(page)).toBe(before);
		// The page column ends at the panel's edge; no scrim, nothing inert. Measured once its slide-in is done.
		await page.locator(PANEL).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
		const panel = (await page.locator(PANEL).boundingBox())!;
		expect(panel.x + panel.width).toBeCloseTo(1280, 0);
		const pad = await page.locator('.page').evaluate((el) => parseFloat(getComputedStyle(el).paddingRight));
		expect(pad).toBeCloseTo(panel.width, 0);
		expect(await page.locator('.page').evaluate((el) => el.closest('[inert]') === null)).toBe(true);
		// With the panel open the strip keeps only the singer and the song.
		await expect(lineAndControls(page)).toBeHidden();
		await shot(page, 'panel-1280x800');
		for (const [width, height] of [
			[1024, 768],
			[1440, 900]
		] as const) {
			await page.setViewportSize({ width, height });
			await expect(page.locator(PANEL)).toBeVisible();
			await shot(page, `panel-${width}x${height}`);
		}
		await page.setViewportSize({ width: 1280, height: 800 });

		// A place in the rail moves the page; the panel stays.
		await page.locator(NAV).getByRole('link', { name: 'Playlists' }).click();
		await expect(page).toHaveURL(/\/playlists$/);
		await expect(page.locator(PANEL)).toBeVisible();
		// Back is the page's: it returns to Discover, and the panel is still there.
		await page.goBack();
		await expect(page).toHaveURL(/\/discover$/);
		await expect(page.locator(PANEL)).toBeVisible();

		// × closes it; Esc does too.
		await page.getByRole('button', { name: 'Close the side panel' }).click();
		await expect(page.locator(PANEL)).toHaveCount(0);
		await lineAndControls(page).click();
		await expect(page.locator(PANEL)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.locator(PANEL)).toHaveCount(0);
		expect(await depth(page)).toBe(before + 1);
	});

	test('WIDE decision 9: crossing the breakpoint with it open keeps it open, as the drawer and back', async ({
		world
	}) => {
		const page = await world.openPhone('Bo');
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/discover');
		await lineAndControls(page).click();
		await expect(page.locator(PANEL)).toBeVisible();

		await page.setViewportSize({ width: 768, height: 1024 });
		await expect(page.locator(PANEL)).toHaveCount(0);
		await expect(page).toHaveURL(/\/(now|line)$/);
		await expect(page.locator('[data-region="song-card"]')).toBeVisible();

		await page.setViewportSize({ width: 1280, height: 800 });
		await expect(page.locator(PANEL)).toBeVisible();
		// Closing the panel that a drawer entry became takes that entry back: the page is Discover again.
		await page.getByRole('button', { name: 'Close the side panel' }).click();
		await expect(page.locator(PANEL)).toHaveCount(0);
		await expect(page).toHaveURL(/\/discover$/);
	});

	test('a phone still opens the drawer sheet on its own entry (AR-33)', async ({ world }) => {
		const page = await world.openPhone('Cy');
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/discover');
		const before = await depth(page);
		await page.locator('[data-region="nowbar"] .open').click();
		await expect(page).toHaveURL(/\/(now|line)$/);
		expect(await depth(page)).toBe(before + 1);
		await expect(page.locator(PANEL)).toHaveCount(0);
	});
});
