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

/** This phone the host, through Take host (D-23; a second take of your own is a no-op). */
export async function hostNow(page: Page): Promise<void> {
	expect((await page.request.post('/api/room/host')).ok()).toBe(true);
}

/** S-06 on a page of its own: Host controls' Stop being host, on a phone made host first; the open confirm. */
export async function stopHostConfirm(page: Page): Promise<Locator> {
	await hostNow(page);
	// Reached in the app, from Room settings' row, so the entry under it is the app's and Back is the app's to hold.
	await page.goto('/room');
	await page.locator('a[href="/room/host"]').first().click();
	await page.waitForURL((u) => u.pathname === '/room/host');
	await page.getByRole('button', { name: new RegExp(`^${en.confirm.stopHost.yes}`) }).click();
	const confirm = page.getByRole('alertdialog');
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
