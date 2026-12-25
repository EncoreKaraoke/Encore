// ENC-NGSET-011 (AT-SET-26, AT-SET-27): G-37's exits, each asked in its row (NG-069). Leave is Profile's; Log out on
// this phone and Delete your history are a kept phone's, on Account.
import { expect, type Locator, type Page } from '@playwright/test';
import { en } from '$lib/copy/en';

/** The open in-row ask: its question, and its two answers. */
export const ask = (page: Page): Locator => page.locator('[data-confirm-row="open"]');
/** Profile's Leave row. */
export const leaveRow = (page: Page): Locator => page.locator('[data-region="profile-leave"] button[data-confirm-row]');
/** Account's Log out or Delete your history row. */
export const accountRow = (page: Page, exit: 'logout' | 'delhist'): Locator =>
	page.locator(`[data-region="account-exits"] [data-row="${exit}"] button[data-confirm-row]`);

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
