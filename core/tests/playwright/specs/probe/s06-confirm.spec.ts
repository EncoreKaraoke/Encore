// ENC-PROB-206 (S-06 Confirm, AR-34, QA-11) on a real build: You's Leave the room on G-29 (DL-BLD-58).
// A confirm is no history entry: opening and cancelling leave history.length as it was, and Back closes it in place.
// Leave is a finished moment (AR-30): it replaces /you with /join, and Back never reaches /you with the room again.
// At 320 px the confirm and Cancel are in view, and while offline the confirm waits, saying why.
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import type { Page } from '@playwright/test';
import { expectOfflineTap } from '../../world/toast';

const YOU = '[data-screen="G-29"]';
const length = (page: Page) => page.evaluate(() => history.length);
const confirmSheet = (page: Page) => page.getByRole('alertdialog');

async function openLeave(page: Page): Promise<void> {
	await page.locator(`${YOU} [data-row="leave"]`).getByRole('button', { name: en.confirm.leave.yes }).click();
	await expect(confirmSheet(page)).toBeVisible();
	await expect(confirmSheet(page).getByRole('heading', { name: en.confirm.leave.title })).toBeFocused();
}

test('S-06-AT-03 (QA-11): opening and cancelling add no history entry; Back closes it and leaves the URL', async ({
	world
}) => {
	const page = await world.openPhone('Ana');
	// Reached in the app (the You tab), so the entry under it is the app's and Back is the app's to hold.
	await page.goto('/');
	await page.locator('[data-region="nowbar"]').getByRole('link', { name: en.nav.you, exact: true }).first().click();
	await expect(page.locator(YOU)).toBeVisible();
	const before = await length(page);
	const url = page.url();

	await openLeave(page);
	expect(await length(page)).toBe(before);
	await confirmSheet(page).getByRole('button', { name: en.state.cancel }).click();
	await expect(confirmSheet(page)).toHaveCount(0);
	expect(await length(page)).toBe(before);

	await openLeave(page);
	await page.goBack();
	await expect(confirmSheet(page)).toHaveCount(0);
	expect(page.url()).toBe(url);
	await expect(page.locator(YOU)).toBeVisible();
});

test('S-06-AT-03, AR-30: Leave the room goes to /join, and Back does not return to /you with the room', async ({
	world
}) => {
	const page = await world.openPhone('Bo');
	await page.goto('/');
	await page.goto('/you');
	await openLeave(page);
	await confirmSheet(page).getByRole('button', { name: en.confirm.leave.yes }).click();
	await expect(page).toHaveURL(/\/join$/);
	await page.goBack();
	// The guard: not joined any more, so the room's pages send them to the join (AR-31).
	await expect(page.locator(YOU)).toHaveCount(0);
});

test('S-06-AT-01: at 320 the confirm and Cancel are in view; offline, the confirm waits and says why', async ({
	world
}) => {
	const page = await world.openPhone('Cy');
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto('/you');
	await openLeave(page);
	const sheet = confirmSheet(page);
	for (const name of [en.confirm.leave.yes, en.state.cancel])
		await expect(sheet.getByRole('button', { name })).toBeInViewport({ ratio: 1 });

	await page.context().setOffline(true);
	// S-01 §6 (#5130): aria-disabled and focusable, a tap toasts why, and no reason line (the banner says it).
	await expect(sheet.getByRole('button', { name: en.confirm.leave.yes })).toHaveAttribute('aria-disabled', 'true', {
		timeout: 10_000
	});
	await expectOfflineTap(page, sheet.getByRole('button', { name: en.confirm.leave.yes }));
	await expect(sheet.getByText(en.state.conn.wait)).toHaveCount(0);
	await page.context().setOffline(false);
	await expect(sheet.getByRole('button', { name: en.confirm.leave.yes })).toBeEnabled({ timeout: 15_000 });
});
