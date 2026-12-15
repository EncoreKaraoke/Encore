import { expect, type Locator, type Page } from '@playwright/test';
import { splitDots } from '$lib/copy/sep';
import { en } from '$lib/copy/en';

/** The toast drawn on screen, sonner's or the bare one. Read a toast's words here: the toaster's hidden live regions
 *  carry them too (#4760), so a page-wide `getByText` finds two. */
export const toast = (page: Page): Locator => page.locator('[data-region="toast-shown"]');

/** The toast saying `text`. A toast's line is a DotLine (DL-BLD-78, #4111): each dot is a `::before` with empty alt
 *  text, so the toast's text is its items run together, and `getByText` on the dotted copy finds nothing. The toast
 *  itself, not sonner's item: offline before the toaster chunk loads, EncToaster draws it bare, with no sonner (#5726). */
export const toastSaying = (page: Page, text: string): Locator =>
	toast(page)
		.locator('[data-region="toast"]')
		.filter({ hasText: splitDots(text).join('') });

/** S-01 §6, AT-08: a control dimmed by the connection stays in the Tab order (aria-disabled, never `disabled`), and a
 *  tap says why in a toast. */
export async function expectOfflineTap(page: Page, control: Locator): Promise<void> {
	await expect(control).toHaveAttribute('aria-disabled', 'true');
	await expect(control).not.toHaveAttribute('disabled');
	await control.click({ force: true });
	await expect(toastSaying(page, en.state.conn.tapToast)).toBeVisible();
}
