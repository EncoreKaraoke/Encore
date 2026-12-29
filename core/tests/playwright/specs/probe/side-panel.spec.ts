// ENC-WIDE-002 (02 C1b, WIDE.md decisions 4 and 9; AR-33, G-19-AT-08): on the wide canvas (ENC-NGW-001) the drawer's
// parts other than The line are a side panel, in the Line pane's place, until ENC-NGW-002. The band's song grows Now in
// place instead (ENC-NGW-003, wide-band.spec.ts), as a cold `/now` does, so a drawer entry (a cold `/now/deck`) opens it here. It leaves the page
// usable; moving between places keeps it open. The phone has no drawer (ENC-NGBE-090), so a crossing has none to keep. The line on the
// canvas is the Line pane (AT-W-01: crossing keeps the party's state). On a real build.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

const PANEL = 'aside[data-region="side-panel"]';
const PANE = '[data-region="line-pane"]';
const CENTRE = '.enc-canvas > .enc-shell-page';
/** The band at rest and a cold `/now` grow Now in place (ENC-NGW-003, #6040), so the panel's way in here is a drawer
 *  entry: a cold `/now/deck` (the song card while you have no next turn). */
const openPanel = (page: Page) => page.goto('/now/deck');
/** Another place, by the top band's avatar: a client-side move to /you (the canvas has no tabs until ENC-NGW-006). */
const toYou = (page: Page) => page.locator('[data-region="top-band"] a.you').click();
const depth = (page: Page) => page.evaluate(() => history.length);

const shot = async (page: Page, name: string) => {
	const dir = process.env.WIDE_SHOTS;
	if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
};

test.describe('previewed', () => {
	test('the panel leaves the page usable, and another place keeps it open (AT-08)', async ({ world }) => {
		const page = await world.openPhone('Ana');
		await page.setViewportSize({ width: 1280, height: 800 });
		await openPanel(page);
		await expect(page.locator(PANEL)).toBeVisible();
		// The panel itself adds no history entry: only the moves below do (AT-08).
		const before = await depth(page);
		// The centre ends at the panel's edge, which takes the Line pane's place; no scrim, nothing inert. Measured once
		// its slide-in is done.
		await page.locator(PANEL).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
		const panel = (await page.locator(PANEL).boundingBox())!;
		expect(panel.x + panel.width).toBeCloseTo(1280, 0);
		const centre = (await page.locator(CENTRE).boundingBox())!;
		expect(centre.x + centre.width).toBeLessThanOrEqual(panel.x + 0.5);
		await expect(page.locator(PANE)).toBeHidden();
		expect(await page.locator(CENTRE).evaluate((el) => el.closest('[inert]') === null)).toBe(true);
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

		// Another place moves the page; the panel stays.
		await toYou(page);
		await expect(page).toHaveURL(/\/you$/);
		await expect(page.locator(PANEL)).toBeVisible();
		expect(await depth(page)).toBe(before + 1);

		// × closes it, and the Line pane is back; Esc closes it too. Neither adds an entry.
		await page.getByRole('button', { name: 'Close the side panel' }).click();
		await expect(page.locator(PANEL)).toHaveCount(0);
		await expect(page.locator(PANE)).toBeVisible();
		expect(await depth(page)).toBe(before + 1);
		await openPanel(page);
		await expect(page.locator(PANEL)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.locator(PANEL)).toHaveCount(0);
		expect(await depth(page)).toBe(before + 2);
	});

	// WIDE decision 9's crossing (the panel as the phone's drawer and back) and a widened drawer entry's panel went with
	// the phone's drawer (ENC-NGBE-090): a phone's entry is the Now page, not a drawer state for the canvas to take on.
	test('a panel from a cold drawer entry stays open on another place, and × closes it for good', async ({ world }) => {
		const page = await world.openPhone('Dee');
		await page.setViewportSize({ width: 1280, height: 800 });
		await openPanel(page);
		await expect(page.locator(PANEL)).toBeVisible();
		await toYou(page);
		await expect(page).toHaveURL(/\/you$/);
		await expect(page.locator(PANEL)).toBeVisible();
		await page.getByRole('button', { name: 'Close the side panel' }).click();
		await page.waitForTimeout(500);
		await expect(page.locator(PANEL)).toHaveCount(0);
		await expect(page).toHaveURL(/\/you$/);
	});

	test('ENC-WIDE-013, AT-W-01: opened at The line on a phone, the canvas shows The line as its pane, not a panel', async ({
		world
	}) => {
		const page = await world.openPhone('Eli');
		await page.setViewportSize({ width: 390, height: 844 });
		// On a phone a cold /line is Now, The line in it (ENC-NGBE-090).
		await page.goto('/line');
		await expect(page.locator('[data-region="now-page"] [data-region="line"]')).toBeVisible();
		for (const [width, height] of [
			[768, 1024],
			[1280, 800]
		] as const) {
			await page.setViewportSize({ width, height });
			await expect(page.locator(PANE), `at ${width}`).toBeVisible();
			await expect(page.locator(PANEL), `at ${width}`).toHaveCount(0);
		}
		// And back on a phone, Now again (it has no bar), nothing scrolling sideways.
		await page.setViewportSize({ width: 390, height: 844 });
		await expect(page.locator(PANE)).toHaveCount(0);
		await expect(page.locator('[data-region="now-page"]')).toBeVisible();
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	});

	test('a phone pushes Now on its own entry, no panel (AR-33)', async ({ world }) => {
		const page = await world.openPhone('Cy');
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/');
		const before = await depth(page);
		await page.locator('[data-region="nowbar"] .open').click();
		await expect(page).toHaveURL(/\/now$/);
		await expect(page.locator('[data-region="now-page"]')).toBeVisible();
		expect(await depth(page)).toBe(before + 1);
		await expect(page.locator(PANEL)).toHaveCount(0);
	});
});
