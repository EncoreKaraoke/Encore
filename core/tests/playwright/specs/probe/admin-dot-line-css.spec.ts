// #5312: the box pill's second line, "0 waiting · 0 failed today", is a DotLine. Its sheet was missing from every
// admin page's first paint, so the items ran together ("0 waiting0 failed today"). A fresh load and a client-side
// navigation both draw the dot between them. Only a build shows it: `vite dev` loads each component's CSS itself.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { t } from '$lib/copy/en-admin';

const PHONE = { width: 390, height: 844 };
/** The pill's second line's later item: its dot is its `::before`, drawn in its start padding. */
const laterItem = (page: Page) => page.locator('[data-region="admin-pill"] small .it').nth(1);
const dotOf = (page: Page) =>
	laterItem(page).evaluate((e) => ({
		dot: getComputedStyle(e, '::before').content,
		pad: parseFloat(getComputedStyle(e).paddingInlineStart)
	}));

test('#5312: the admin pill draws its dot line on a fresh load and after a client-side navigation', async ({
	world,
	browser
}) => {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport: PHONE });
	const page = await context.newPage();
	await world.becomeHost(page);

	await page.goto('/admin/network');
	await expect(laterItem(page)).toBeVisible();
	const fresh = await dotOf(page);
	expect(fresh.dot, 'fresh load: the dot is drawn').toContain('·');
	expect(fresh.pad, 'fresh load: the dot has its room').toBeGreaterThan(0);

	await page.getByRole('link', { name: t.admin.shell.tabs.songs }).click();
	await expect(page).toHaveURL(/\/admin\/(library|metrics)/);
	await expect(laterItem(page)).toBeVisible();
	const navigated = await dotOf(page);
	expect(navigated.dot, 'client navigation: the dot is drawn').toContain('·');
	expect(navigated.pad).toBeGreaterThan(0);
	await context.close();
});
