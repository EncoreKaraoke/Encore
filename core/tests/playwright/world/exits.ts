// ENC-NGSET-011 (AT-SET-26, AT-SET-27): G-37's exits, each asked in its row (NG-069). Leave is Profile's; Log out on
// this phone and Delete your history are a kept phone's, on Account, as Keep me off is.
import { expect, type Locator, type Page } from '@playwright/test';
import { en } from '$lib/copy/en';

/** The open in-row ask: its question, and its two answers. */
export const ask = (page: Page): Locator => page.locator('[data-confirm-row="open"]');
/** Profile's Leave row. */
export const leaveRow = (page: Page): Locator => page.locator('[data-region="profile-leave"] button[data-confirm-row]');
/** Account's Log out or Delete your history row. */
export const accountRow = (page: Page, exit: 'logout' | 'delhist'): Locator =>
	page.locator(`[data-region="account-exits"] [data-row="${exit}"] button[data-confirm-row]`);

/** Account's Keep me on this phone: a switch whose off asks in its row. */
export const keepSwitch = (page: Page, name: string = en.you.account.keep): Locator =>
	page.locator('[data-screen="G-31"] [data-row="keep"]').getByRole('switch', { name });

/** On Account, kept: Keep off, then its Forget me. */
export async function forgetHere(page: Page): Promise<void> {
	await keepSwitch(page).click();
	await ask(page).getByRole('button', { name: en.you.account.keepOffConfirm.yes }).click();
	await expect(keepSwitch(page)).not.toBeChecked();
}

/** The Room sheet's End the night row (H-05). */
export const endNightRow = (page: Page): Locator =>
	page.locator('[data-room-sheet]').getByRole('button', { name: new RegExp(`^${en.host.control.night.label}`) });

/** S-06 on the Room sheet's End the night, which still asks in the sheet (Stop being host asks in its row,
 *  ENC-NGSET-008); the open confirm. Reached in the app (the Now bar, then Now's Room row), so the entries under it
 *  are the app's and Back is the app's to hold. */
export async function endNightConfirm(page: Page): Promise<Locator> {
	await page.goto('/');
	await page.locator('[data-region="nowbar"] .open').click();
	await page.locator('[data-room-row]').click();
	await endNightRow(page).click();
	const confirm = page.getByRole('alertdialog', { name: en.confirm.endNight.title });
	await expect(confirm).toBeVisible();
	return confirm;
}

/** On Profile: the Leave row, then its Leave; it lands on G-02's `/join`. */
export async function leaveHere(page: Page): Promise<void> {
	await leaveRow(page).click();
	await ask(page)
		.getByRole('button', { name: en.confirm.inRow.leave('').act, exact: true })
		.click();
	await page.waitForURL((u) => u.pathname === '/join');
}

/** Leave as a guest does, from Profile. */
export async function leaveFromProfile(page: Page): Promise<void> {
	await page.goto('/profile');
	await expect(leaveRow(page)).toBeEnabled({ timeout: 15_000 });
	await leaveHere(page);
}
