// ENC-WIDE-002 (02 C1b, WIDE.md decisions 4 and 9; AR-33, G-19-AT-08): on the wide canvas (ENC-NGW-001) the drawer's
// parts other than The line are a side panel, in the Line pane's place, until ENC-NGW-002. Opening it adds no history
// entry and leaves the page usable; moving between places keeps it open; crossing 37.5em keeps it open as the drawer
// and back. The line on the canvas is the Line pane (AT-W-01: crossing keeps the party's state). On a real build.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

const PANEL = 'aside[data-region="side-panel"]';
const PANE = '[data-region="line-pane"]';
const CENTRE = '.enc-canvas > .enc-shell-page';
const lineAndControls = (page: Page) => page.getByRole('button', { name: 'Line and controls' });
/** Another place, by the top band's avatar: a client-side move to /you (the canvas has no tabs until ENC-NGW-006). */
const toYou = (page: Page) => page.locator('[data-region="top-band"] a.you').click();
const depth = (page: Page) => page.evaluate(() => history.length);

const shot = async (page: Page, name: string) => {
	const dir = process.env.WIDE_SHOTS;
	if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
};

test.describe('previewed', () => {
	test('opening the panel adds no history entry, the page stays usable, and another place keeps it open (AT-08)', async ({
		world
	}) => {
		const page = await world.openPhone('Ana');
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/');
		await expect(lineAndControls(page)).toBeVisible();
		const before = await depth(page);
		await lineAndControls(page).click();
		await expect(page.locator(PANEL)).toBeVisible();
		await expect(page).toHaveURL(/:\d+\/$/);
		expect(await depth(page)).toBe(before);
		// The centre ends at the panel's edge, which takes the Line pane's place; no scrim, nothing inert. Measured once
		// its slide-in is done.
		await page.locator(PANEL).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
		const panel = (await page.locator(PANEL).boundingBox())!;
		expect(panel.x + panel.width).toBeCloseTo(1280, 0);
		const centre = (await page.locator(CENTRE).boundingBox())!;
		expect(centre.x + centre.width).toBeLessThanOrEqual(panel.x + 0.5);
		await expect(page.locator(PANE)).toBeHidden();
		expect(await page.locator(CENTRE).evaluate((el) => el.closest('[inert]') === null)).toBe(true);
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

		// Another place moves the page; the panel stays.
		await toYou(page);
		await expect(page).toHaveURL(/\/you$/);
		await expect(page.locator(PANEL)).toBeVisible();
		// Back is the page's: it returns to Discover, and the panel is still there.
		await page.goBack();
		await expect(page).toHaveURL(/:\d+\/$/);
		await expect(page.locator(PANEL)).toBeVisible();

		// × closes it, and the Line pane is back; Esc closes it too.
		await page.getByRole('button', { name: 'Close the side panel' }).click();
		await expect(page.locator(PANEL)).toHaveCount(0);
		await expect(page.locator(PANE)).toBeVisible();
		await lineAndControls(page).click();
		await expect(page.locator(PANEL)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.locator(PANEL)).toHaveCount(0);
		expect(await depth(page)).toBe(before + 1);
	});

	test('WIDE decision 9: crossing 37.5em with it open keeps it open, as the drawer and back', async ({ world }) => {
		const page = await world.openPhone('Bo');
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/');
		await lineAndControls(page).click();
		await expect(page.locator(PANEL)).toBeVisible();

		await page.setViewportSize({ width: 390, height: 844 });
		await expect(page.locator(PANEL)).toHaveCount(0);
		await expect(page).toHaveURL(/\/(now|line)$/);
		await expect(page.locator('[data-region="song-card"]')).toBeVisible();

		await page.setViewportSize({ width: 1280, height: 800 });
		await expect(page.locator(PANEL)).toBeVisible();
		// Closing the panel that a drawer entry became takes that entry back: the page is Discover again, and the panel
		// does not come back while that entry goes (the #2602 review's × trap).
		await page.getByRole('button', { name: 'Close the side panel' }).click();
		await expect(page.locator(PANEL)).toHaveCount(0);
		await expect(page).toHaveURL(/:\d+\/$/);
		await page.waitForTimeout(500);
		await expect(page.locator(PANEL)).toHaveCount(0);
	});

	test('a panel that came from a drawer entry stays open on another place: after a widen, and after a cold /now', async ({
		world
	}) => {
		const page = await world.openPhone('Dee');
		// Open, narrow (the drawer on its entry), widen (the panel), then another place: still open.
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/');
		await lineAndControls(page).click();
		await page.setViewportSize({ width: 390, height: 844 });
		await expect(page).toHaveURL(/\/(now|line)$/);
		const drawerDepth = await depth(page);
		await page.setViewportSize({ width: 1280, height: 800 });
		await expect(page.locator(PANEL)).toBeVisible();
		// Narrowing again with that entry still up shows it as the drawer, with no second `/now` pushed on top.
		await page.setViewportSize({ width: 390, height: 844 });
		await expect(page.locator('[data-region="song-card"]')).toBeVisible();
		expect(await depth(page)).toBe(drawerDepth);
		await page.setViewportSize({ width: 1280, height: 800 });
		await expect(page.locator(PANEL)).toBeVisible();
		await toYou(page);
		await expect(page).toHaveURL(/\/you$/);
		await expect(page.locator(PANEL)).toBeVisible();

		// A cold `/now` at 1280: the panel, and it stays open on You too; × then closes it for good.
		await page.goto('/now');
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
		await page.goto('/line');
		await expect(page.locator('[data-drawer="line"]')).toBeVisible();
		for (const [width, height] of [
			[768, 1024],
			[1280, 800]
		] as const) {
			await page.setViewportSize({ width, height });
			await expect(page.locator(PANE), `at ${width}`).toBeVisible();
			await expect(page.locator(PANEL), `at ${width}`).toHaveCount(0);
		}
		// And back on a phone, the page and its bar, nothing scrolling sideways.
		await page.setViewportSize({ width: 390, height: 844 });
		await expect(page.locator(PANE)).toHaveCount(0);
		await expect(page.locator('[data-region="nowbar"]')).toBeVisible();
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	});

	test('a phone still opens the drawer sheet on its own entry (AR-33)', async ({ world }) => {
		const page = await world.openPhone('Cy');
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/');
		const before = await depth(page);
		await page.locator('[data-region="nowbar"] .open').click();
		await expect(page).toHaveURL(/\/(now|line)$/);
		expect(await depth(page)).toBe(before + 1);
		await expect(page.locator(PANEL)).toHaveCount(0);
	});
});
