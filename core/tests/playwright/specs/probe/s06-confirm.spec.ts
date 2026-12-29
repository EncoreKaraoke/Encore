// ENC-PROB-206 (S-06 Confirm, AR-34, QA-11) on a real build: the Room sheet's End the night, which asks first.
// ENC-NGSET-011 moved Leave, Log out, Delete your history and Keep me off into their rows (NG-069), and ENC-NGSET-008
// Stop being host, so this sheet's own rules are read on a sheet that still asks in one. A confirm is no history entry:
// opening and cancelling leave history.length as it was, and Back closes it in place. At 320 px the confirm and Cancel
// are in view, and while offline the confirm waits, saying why. Leave's finished moment (AR-30) is G-37's
// (you-exits.spec.ts).
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import type { Page } from '@playwright/test';
import { expectOfflineTap } from '../../world/toast';
import { endNightConfirm, endNightRow } from '../../world/exits';

const END = en.confirm.endNight;
const length = (page: Page) => page.evaluate(() => history.length);
const confirmSheet = (page: Page) => page.getByRole('alertdialog');

test('S-06-AT-03 (QA-11): opening and cancelling add no history entry; Back closes it and leaves the URL', async ({
	world
}) => {
	const page = await world.openPhone('Ana');
	await endNightConfirm(page);
	const before = await length(page);
	const url = page.url();
	await expect(confirmSheet(page).getByRole('heading', { name: END.title })).toBeFocused();
	await confirmSheet(page).getByRole('button', { name: en.state.cancel }).click();
	await expect(confirmSheet(page)).toHaveCount(0);
	expect(await length(page)).toBe(before);

	await endNightRow(page).click();
	await expect(confirmSheet(page)).toBeVisible();
	expect(await length(page)).toBe(before);
	await page.goBack();
	await expect(confirmSheet(page)).toHaveCount(0);
	expect(page.url()).toBe(url);
});

test('S-06-AT-01: at 320 the confirm and Cancel are in view; offline, the confirm waits and says why', async ({
	world
}) => {
	const page = await world.openPhone('Cy');
	await page.setViewportSize({ width: 320, height: 640 });
	const sheet = await endNightConfirm(page);
	for (const name of [END.yes, en.state.cancel])
		await expect(sheet.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });

	await page.context().setOffline(true);
	// S-01 §6 (#5130): aria-disabled and focusable, a tap toasts why, and no reason line (the banner says it).
	const yes = sheet.getByRole('button', { name: END.yes, exact: true });
	await expect(yes).toHaveAttribute('aria-disabled', 'true', { timeout: 10_000 });
	await expectOfflineTap(page, yes);
	await expect(sheet.getByText(en.state.conn.wait)).toHaveCount(0);
	await page.context().setOffline(false);
	await expect(yes).toBeEnabled({ timeout: 15_000 });
});
