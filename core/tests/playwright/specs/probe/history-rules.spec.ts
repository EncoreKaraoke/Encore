// ENC-SHELL-002 (01 §6; AR-30, AR-31, AR-33, AR-34; QA-11): the phone's history rules on a real build, through the
// (client) and (moment) stand-ins (DL-BLD-58).
//   * Join and End your song are finished moments: Back and Forward never show them again.
//   * The drawer is a shallow entry: opening it then Back closes it.
//   * A confirm is no entry: history.length does not move, and Back closes it where it is.
import { test, expect } from '../../world/fixtures';
import { withTurn } from '../../world/turns';
import { en } from '$lib/copy/en';
import type { Page } from '@playwright/test';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const standIn = (page: Page, name: string) => page.locator(`[data-stand-in="${name}"]`);
const length = (page: Page) => page.evaluate(() => history.length);

test('QA-11, AR-31: a joined phone that goes to /join is sent home, and Back and Forward never show it', async ({
	world
}) => {
	const page = await world.openPhone('Ana');
	await page.goto('/search');
	await expect(standIn(page, 'search')).toBeVisible();
	await page.goto('/join');
	await expect(page).not.toHaveURL(/\/join/);
	await expect(standIn(page, 'join')).toHaveCount(0);
	await page.goBack();
	await expect(standIn(page, 'search')).toBeVisible();
	await page.goForward();
	await expect(page).not.toHaveURL(/\/join/);
	await expect(standIn(page, 'join')).toHaveCount(0);
});

test('QA-11, AR-30: End your song replaces /turn, so Back and Forward never re-open it', async ({ world }) => {
	test.setTimeout(120_000);
	const { page, worker } = await withTurn(world, 'Bo');
	try {
		await page.goto('/search');
		await standIn(page, 'search').getByRole('link', { name: en.nowbar.youreNext }).click();
		await expect(standIn(page, 'turn')).toBeVisible();
		const before = await length(page);
		await standIn(page, 'turn').getByRole('button', { name: en.room.playback.endSong }).click();
		await expect(page).toHaveURL(/\/search$/);
		// Replaced, not pushed: the turn's entry is now this one.
		expect(await length(page)).toBe(before);
		await page.goBack();
		await expect(standIn(page, 'search')).toBeVisible();
		await expect(standIn(page, 'turn')).toHaveCount(0);
		await page.goForward();
		await expect(standIn(page, 'search')).toBeVisible();
		await expect(standIn(page, 'turn')).toHaveCount(0);
	} finally {
		await worker.stop();
	}
});

test('AR-33: opening the drawer pushes /line, and Back closes it', async ({ world }) => {
	const page = await world.openPhone('Cy');
	await page.goto('/search');
	await expect(standIn(page, 'search')).toBeVisible();
	await standIn(page, 'search').getByRole('button', { name: en.nowbar.lineAndControls }).click();
	await expect(page).toHaveURL(/\/line$/);
	await expect(page.getByRole('dialog', { name: en.drawer.label })).toBeVisible();
	await page.goBack();
	await expect(page).toHaveURL(/\/search$/);
	await expect(page.getByRole('dialog', { name: en.drawer.label })).toHaveCount(0);
});

test('AR-34: a confirm adds no history entry, and Back closes it without leaving the page', async ({ world }) => {
	test.setTimeout(120_000);
	const { page, worker } = await withTurn(world, 'Di');
	// Reached in the app, as a phone reaches any page: the entry under it is the app's own, so Back is the app's.
	await page.goto('/search');
	await standIn(page, 'search').getByRole('link', { name: en.nowbar.youreNext }).click();
	await standIn(page, 'turn').getByRole('link', { name: en.nav.discover }).click();
	await expect(standIn(page, 'search')).toBeVisible();
	await worker.stop();
	const url = page.url();
	const before = await length(page);
	await standIn(page, 'search').getByRole('button', { name: en.confirm.leave.yes }).click();
	await expect(page.getByRole('alertdialog')).toBeVisible();
	expect(await length(page)).toBe(before);
	await page.goBack();
	await expect(page.getByRole('alertdialog')).toHaveCount(0);
	expect(page.url()).toBe(url);
	await expect(standIn(page, 'search')).toBeVisible();
	await standIn(page, 'search').getByRole('button', { name: en.confirm.leave.yes }).click();
	await expect(page.getByRole('alertdialog')).toBeVisible();
	await page.getByRole('alertdialog').getByRole('button', { name: en.state.cancel, exact: true }).click();
	await expect(page.getByRole('alertdialog')).toHaveCount(0);
	expect(await length(page)).toBe(before);
});
