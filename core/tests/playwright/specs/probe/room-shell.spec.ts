// ENC-WIDE-005 (C-04 §3.1, C-01 §4): the Room settings shell on a real build, previewed (DL-BLD-58). On both shells
// the page shows alone, with Back (AT-W-27); the split view's area list is gone (#6090).
// shortcut: /room is a stand-in for C-01 (#2050); its pages land with C-01 to C-14 and C-23.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';

/** The split view's area list, which no width draws any more. */
const NAV = '[data-region="room-areas"]';
const PAGE = '[data-region="room-page"]';
const title = (page: Page) => page.locator('[data-region="room-head"] h1');
const back = (page: Page) => page.locator('[data-region="room-head"]').getByRole('button', { name: en.nav.back });

async function at(page: Page, width: number) {
	await page.setViewportSize({ width, height: 800 });
	await page.goto('/room');
	await expect(page.locator(PAGE)).toBeVisible();
}

test.describe('previewed', () => {
	// AT-W-27: the canvas's centre column is narrower than 55em, so the hub and every sub-page open there one at a
	// time, as on a phone (the split view's list beside the page is gone with the rail, ENC-NGW-001). 1600: from 90em
	// the column is widest (56rem), closest to the split's 55em.
	test('ENC-WIDE-005, AT-W-27: at 390, 1000, 1280 and 1600 one page shows, with Back and the in-page list', async ({
		world
	}) => {
		const page = await world.openPhone('Ana');
		for (const width of [390, 1000, 1280, 1600]) {
			await at(page, width);
			await expect(page.locator(NAV), `${width}`).toBeHidden();
			await expect(back(page), `${width}`).toBeVisible();
			await expect(title(page), `${width}`).toHaveText(en.room.hub.title);
			await expect(page.locator('[data-region="room-group"]'), `${width}`).toBeVisible();
			expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}`).toBe(true);
		}
	});

	// ENC-NGSET-003: Room settings' door is Discover's gear, so its parent is Discover.
	test('ENC-WIDE-005: Back on a phone goes to the parent page given by the page (Room settings’ is /)', async ({
		world
	}) => {
		const page = await world.openPhone('Bo');
		await page.setViewportSize({ width: 390, height: 800 });
		await page.goto('/you');
		await page.goto('/room');
		await back(page).click();
		await expect(page).toHaveURL(/\/$/);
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
			.locator('[data-region="room-group"]')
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
		await page.locator('nav[aria-label="Main"]').getByRole('link', { name: 'Search', exact: true }).click();
		await expect(page).not.toHaveURL(/\/room/);
		await page.goBack();
		await titled(/\/room$/);
		// The wide canvas (AT-W-27): the hub's own rows, in the centre column.
		await page.setViewportSize({ width: 1280, height: 800 });
		await page
			.locator('[data-region="room-group"]')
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
