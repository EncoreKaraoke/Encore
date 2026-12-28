// ENC-PROB-206 (S-06 Confirm, AR-34, QA-11) on a real build: Account's Keep me off, which asks first (DL-E-04).
// ENC-NGSET-011 moved You's Leave to Profile's row (NG-069), so this sheet's own rules are read on Keep's.
// A confirm is no history entry: opening and cancelling leave history.length as it was, and Back closes it in place.
// At 320 px the confirm and Cancel are in view, and while offline the confirm waits, saying why. Leave's finished
// moment (AR-30) is G-37's (you-exits.spec.ts).
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import type { Page } from '@playwright/test';
import { expectOfflineTap } from '../../world/toast';

const ACCOUNT = '[data-screen="G-31"]';
const OFF = en.you.account.keepOffConfirm;
const length = (page: Page) => page.evaluate(() => history.length);
const confirmSheet = (page: Page) => page.getByRole('alertdialog');

/** Account, kept, reached in the app (Profile's row, ENC-NGYOU-001), so the entry under it is the app's and Back is
 *  the app's to hold. */
async function account(page: Page): Promise<void> {
	expect((await page.request.post('/api/me/keep', { data: {} })).ok()).toBe(true);
	await page.goto('/profile');
	await page
		.locator('[data-screen="profile"]')
		.getByRole('link', { name: new RegExp(`^${en.you.account.title}`) })
		.click();
	await expect(page.locator(`${ACCOUNT} h1`)).toBeFocused({ timeout: 15_000 });
}
async function openKeepOff(page: Page): Promise<void> {
	await page.locator(ACCOUNT).getByRole('switch', { name: en.you.account.keep }).click();
	await expect(confirmSheet(page)).toBeVisible();
	await expect(confirmSheet(page).getByRole('heading', { name: OFF.title })).toBeFocused();
}

test('S-06-AT-03 (QA-11): opening and cancelling add no history entry; Back closes it and leaves the URL', async ({
	world
}) => {
	const page = await world.openPhone('Ana');
	await account(page);
	const before = await length(page);
	const url = page.url();

	await openKeepOff(page);
	expect(await length(page)).toBe(before);
	await confirmSheet(page).getByRole('button', { name: en.state.cancel }).click();
	await expect(confirmSheet(page)).toHaveCount(0);
	expect(await length(page)).toBe(before);

	await openKeepOff(page);
	await page.goBack();
	await expect(confirmSheet(page)).toHaveCount(0);
	expect(page.url()).toBe(url);
	await expect(page.locator(ACCOUNT)).toBeVisible();
	await expect(page.locator(ACCOUNT).getByRole('switch', { name: en.you.account.keep })).toBeChecked();
});

test('S-06-AT-01: at 320 the confirm and Cancel are in view; offline, the confirm waits and says why', async ({
	world
}) => {
	const page = await world.openPhone('Cy');
	await page.setViewportSize({ width: 320, height: 640 });
	await account(page);
	await openKeepOff(page);
	const sheet = confirmSheet(page);
	for (const name of [OFF.yes, en.state.cancel])
		await expect(sheet.getByRole('button', { name })).toBeInViewport({ ratio: 1 });

	await page.context().setOffline(true);
	// S-01 §6 (#5130): aria-disabled and focusable, a tap toasts why, and no reason line (the banner says it).
	await expect(sheet.getByRole('button', { name: OFF.yes })).toHaveAttribute('aria-disabled', 'true', {
		timeout: 10_000
	});
	await expectOfflineTap(page, sheet.getByRole('button', { name: OFF.yes }));
	await expect(sheet.getByText(en.state.conn.wait)).toHaveCount(0);
	await page.context().setOffline(false);
	await expect(sheet.getByRole('button', { name: OFF.yes })).toBeEnabled({ timeout: 15_000 });
});
