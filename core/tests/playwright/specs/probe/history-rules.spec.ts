// ENC-SHELL-002 (01 §6; AR-30, AR-31, AR-33, AR-34; QA-11): the phone's history rules on a real build, from G-29 You
// (DL-BLD-58) and the (moment) /turn.
//   * Join is a finished moment: Back and Forward never show it again; /turn re-resolves from the room.
//   * The drawer is a shallow entry: opening it then Back closes it.
//   * A confirm is no entry: history.length does not move, and Back closes it where it is.
// No (client) screen links into /turn yet outside a turn's own moments, so the test puts a plain link on the page.
import { test, expect } from '../../world/fixtures';
import { withTurn } from '../../world/turns';
import { en } from '$lib/copy/en';
import type { Page } from '@playwright/test';

const standIn = (page: Page, name: string) => page.locator(`[data-stand-in="${name}"]`);
const you = (page: Page) => page.locator('[data-screen="G-29"]');
const length = (page: Page) => page.evaluate(() => history.length);
/** A plain in-app link to `href`, clicked: the app's router takes it, as it does any link on the page. It goes in once
 *  the router has started, which is after hydration: put in sooner, hydration drops it as a node it doesn't expect, and
 *  a click before the router listens is a native load with its own history entry. SvelteKit's router sets
 *  `history.scrollRestoration` to `manual` as it starts, and the app never sets it. A marker on `window` must outlive
 *  the URL change: a full page load clears it, so a native load fails here. */
async function follow(page: Page, href: string): Promise<void> {
	await page.waitForFunction(() => history.scrollRestoration === 'manual');
	await page.evaluate((to) => {
		const a = Object.assign(document.createElement('a'), { href: to, textContent: to });
		a.dataset.testLink = '';
		document.querySelector('main')!.append(a);
		(window as { testFollow?: string }).testFollow = to;
	}, href);
	await page.locator('a[data-test-link]').click();
	await page.waitForURL((url) => url.pathname === href);
	expect(await page.evaluate(() => (window as { testFollow?: string }).testFollow)).toBe(href);
}
const ACCOUNT = '[data-screen="G-31"]';
/** Account's Keep me on this phone, on: turning it off asks first (S-06). */
const keepOff = (page: Page) => page.locator(ACCOUNT).getByRole('switch', { name: en.you.account.keep });

test('QA-11, AR-31: a joined phone that goes to /join is sent home, and Back and Forward never show it', async ({
	world
}) => {
	const page = await world.openPhone('Ana');
	await page.goto('/you');
	await expect(you(page)).toBeVisible();
	await page.goto('/join');
	await expect(page).not.toHaveURL(/\/join/);
	await expect(standIn(page, 'join')).toHaveCount(0);
	await page.goBack();
	await expect(you(page)).toBeVisible();
	await page.goForward();
	await expect(page).not.toHaveURL(/\/join/);
	await expect(standIn(page, 'join')).toHaveCount(0);
});

test('AR-31: Back onto an entry the guard sends on shows the URL it landed on, not the finished moment’s', async ({
	world,
	browser
}) => {
	const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
	await page.goto('/join');
	await follow(page, `/join/${world.code}`);
	await page.getByLabel('Your name').fill('Ana');
	await page.getByRole('button', { name: "I'm in" }).click();
	await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
	// Back pops the code page's entry; the guard sends a joined phone home from it, and the address bar says so.
	await page.goBack();
	await expect(page.locator('[data-region="nowbar"]')).toBeVisible();
	await expect(page).toHaveURL(/\/$/);
	await page.context().close();
});

// The after-song's replace (AR-30: Back and Forward never re-open a finished moment) is G-24's flow spec,
// after-song.spec.ts, which can end a song on a fixture build.
test('QA-11, AR-31: Back and Forward onto /turn while you wait show Waiting again, from the room as it is', async ({
	world
}) => {
	test.setTimeout(120_000);
	const { page, worker } = await withTurn(world, 'Bo', { waiting: true });
	const turn = page.locator('[data-region="turn"], [data-stand-in="turn"]');
	try {
		await page.goto('/you');
		await follow(page, '/turn');
		await expect(turn.first()).toBeVisible();
		await follow(page, '/you');
		await expect(you(page)).toBeVisible();
		await page.goBack();
		await expect(page).toHaveURL(/\/turn$/);
		await expect(turn.first()).toBeVisible();
		await page.goForward();
		await expect(you(page)).toBeVisible();
	} finally {
		await worker.stop();
	}
});

test('AR-33: opening the drawer pushes its entry, and Back closes it', async ({ world }) => {
	const page = await world.openPhone('Cy');
	await page.goto('/you');
	await expect(you(page)).toBeVisible();
	// The Now bar pill's handle opens the drawer at its part (/now, or /line when you're in it).
	await page.locator('[data-region="nowbar"] .handle').click();
	await expect(page).toHaveURL(/\/(now|line)$/);
	await expect(page.getByRole('dialog', { name: en.drawer.label })).toBeVisible();
	await page.goBack();
	await expect(page).toHaveURL(/\/you$/);
	await expect(page.getByRole('dialog', { name: en.drawer.label })).toHaveCount(0);
});

test('AR-34: a confirm adds no history entry, and Back closes it without leaving the page', async ({ world }) => {
	test.setTimeout(120_000);
	const { page, worker } = await withTurn(world, 'Di', { waiting: true });
	// ENC-NGSET-011: Leave asks in its row now; Account's Keep me off is a confirm sheet, on a kept phone (kept before
	// the load, so the page knows it).
	expect((await page.request.post('/api/me/keep', { data: {} })).ok()).toBe(true);
	// Reached in the app, as a phone reaches any page: the entry under it is the app's own, so Back is the app's.
	await page.goto('/you');
	await follow(page, '/turn');
	await expect(page.locator('[data-region="turn"], [data-stand-in="turn"]').first()).toBeVisible();
	await follow(page, '/you/account');
	await expect(page.locator(`${ACCOUNT} h1`)).toBeFocused({ timeout: 15_000 });
	await worker.stop();
	const url = page.url();
	const before = await length(page);
	await keepOff(page).click();
	await expect(page.getByRole('alertdialog')).toBeVisible();
	expect(await length(page)).toBe(before);
	await page.goBack();
	await expect(page.getByRole('alertdialog')).toHaveCount(0);
	expect(page.url()).toBe(url);
	await expect(page.locator(ACCOUNT)).toBeVisible();
	await keepOff(page).click();
	await expect(page.getByRole('alertdialog')).toBeVisible();
	await page.getByRole('alertdialog').getByRole('button', { name: en.state.cancel, exact: true }).click();
	await expect(page.getByRole('alertdialog')).toHaveCount(0);
	expect(await length(page)).toBe(before);
});
