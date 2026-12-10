// ENC-WIDE-005 (C-04 §3.1, C-01 §4): the Room settings shell on a real build, previewed (DL-BLD-58). From a 55em page
// column the area list and the page sit side by side, with no Back; below it they stack and only the page shows. The
// query is in em, so at 130 % text the column must be wider to split.
// shortcut: /room is a stand-in for C-01 (#2050); its pages land with C-01 to C-14 and C-23.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';

const NAV = '[data-region="room-areas"]';
const PAGE = '[data-region="room-page"]';
/** The h1 as shown: C-01's split title replaces the hub's in the split view. */
const title = (page: Page) => page.locator('[data-region="room-head"] h1 span:visible');
const back = (page: Page) =>
	page.locator('[data-region="room-head"]').getByRole('button', { name: en.room.shell.back });

async function at(page: Page, width: number, text = 100) {
	await page.setViewportSize({ width, height: 800 });
	await page.goto('/room');
	if (text !== 100) await page.evaluate((t) => (document.documentElement.style.fontSize = `${t}%`), text);
	await expect(page.locator(PAGE)).toBeVisible();
}

/** The area list's right edge sits at or left of the page column's left edge: side by side. */
async function sideBySide(page: Page): Promise<boolean> {
	const nav = (await page.locator(NAV).boundingBox())!;
	const col = (await page.locator(PAGE).boundingBox())!;
	return nav.x + nav.width <= col.x + 1 && Math.abs(nav.y - col.y) < 2;
}

test.describe('previewed', () => {
	test('ENC-WIDE-005: from a 55em column the list and the page sit side by side, with no Back; below it they stack', async ({
		world
	}) => {
		const page = await world.openPhone('Ana');
		// 1280 px: well past 55em (880 px at 100 %).
		await at(page, 1280);
		await expect(page.locator(NAV)).toBeVisible();
		expect(await sideBySide(page)).toBe(true);
		await expect(back(page)).toBeHidden();
		await expect(title(page)).toHaveText(en.room.hub.titleSplit);
		await expect(page.locator(NAV).getByRole('link', { name: en.room.areas.ready })).toHaveAttribute(
			'aria-current',
			'page'
		);
		// The in-page area list is the nav's job in the split; Tonight's moments, which the nav lacks, stay (#2156).
		const hub = page.locator('[data-region="room-hub-areas"]');
		await expect(hub.getByRole('link', { name: new RegExp(`^${en.room.areas.turns}`) })).toBeHidden();
		await expect(hub.locator('[data-region="room-moments"]')).toBeVisible();

		// 390 px: a phone column, one page, with Back and the in-page list.
		await at(page, 390);
		await expect(page.locator(NAV)).toBeHidden();
		await expect(back(page)).toBeVisible();
		await expect(title(page)).toHaveText(en.room.hub.title);
		await expect(page.locator('[data-region="room-hub-areas"]')).toBeVisible();
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

		// 1000 px: past 55em at 100 % text (880 px), short of it at 130 % (1144 px).
		await at(page, 1000);
		await expect(page.locator(NAV)).toBeVisible();
		await at(page, 1000, 130);
		await expect(page.locator(NAV)).toBeHidden();
		await expect(back(page)).toBeVisible();
	});

	test('ENC-WIDE-005: Back on a phone goes to the parent page given by the page (the hub’s is /you)', async ({
		world
	}) => {
		const page = await world.openPhone('Bo');
		await page.setViewportSize({ width: 390, height: 800 });
		await page.goto('/you');
		await page.goto('/room');
		await back(page).click();
		await expect(page).toHaveURL(/\/you$/);
	});

	test('#5022: after a cold load, Back from the parent and the browser’s Back, Back again stays in the app', async ({
		world
	}) => {
		const page = await world.openPhone('Bo');
		await page.setViewportSize({ width: 390, height: 800 });
		await page.goto('/room/sound');
		await expect(back(page)).toBeVisible();
		await back(page).click();
		await expect(page).toHaveURL(/\/room$/);
		// Back on the cold entry again: the page before it is the parent, but the entry before it isn't the app's.
		await page.goBack();
		await expect(page).toHaveURL(/\/room\/sound$/);
		await back(page).click();
		await expect(page).toHaveURL(/\/room$/);
	});

	test('C-04 §3.1: the page title takes focus on arrival, going in and coming Back (after SvelteKit’s focus reset)', async ({
		world
	}) => {
		const page = await world.openPhone('Di');
		await page.setViewportSize({ width: 390, height: 800 });
		const h1 = page.locator('[data-region="room-head"] h1');
		// Focused, and still focused once the navigation has settled (SvelteKit resets focus at its end).
		const titled = async (url: RegExp) => {
			await expect(page).toHaveURL(url);
			await page.waitForTimeout(400);
			expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('H1');
		};
		await page.goto('/room');
		await titled(/\/room$/);
		// In: the hub's Turns row by keyboard, a client navigation.
		await page
			.locator('[data-region="room-hub-areas"]')
			.getByRole('link', { name: /^Turns/ })
			.focus();
		await page.keyboard.press('Enter');
		await titled(/\/room\/turns$/);
		// Back with the page's own Back by keyboard (history.back()), then the browser's.
		await back(page).focus();
		await page.keyboard.press('Enter');
		await titled(/\/room$/);
		await page.goForward();
		await titled(/\/room\/turns$/);
		await page.goBack();
		await titled(/\/room$/);
		// Out to another place by its tab, and Back into the hub.
		await page.getByRole('link', { name: 'Discover' }).first().click();
		await expect(page).not.toHaveURL(/\/room/);
		await page.goBack();
		await titled(/\/room$/);
		// Wide: the split nav's own rows.
		await page.setViewportSize({ width: 1280, height: 800 });
		await page
			.locator(NAV)
			.getByRole('link', { name: /^Turns/ })
			.click();
		await titled(/\/room\/turns$/);
		await page.goBack();
		await titled(/\/room$/);
		await expect(h1).toBeFocused();
	});

	// The PR's frames: ROOM_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the shell at 390, 1000 and 1280', async ({ world }) => {
		const dir = process.env.ROOM_SHOTS;
		test.skip(!dir, 'ROOM_SHOTS not set');
		const page = await world.openPhone('Cy');
		for (const width of [390, 1000, 1280]) {
			await at(page, width);
			await page.waitForTimeout(300);
			await page.screenshot({ path: `${dir}/room-${width}.png` });
		}
	});
});
