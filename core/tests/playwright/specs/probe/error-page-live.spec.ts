// PH-01, switch group 1 (#2000): S-02 and S-03 draw for any failure outside /tv and /admin, on a built box with no
// preview flag. /tv keeps the old page until it ships, and an /admin error never draws a moment.
import { test, expect } from '../../world/fixtures';

// The fixture door's `?state=error` fails the page's load (fixture-fault.ts); no preview flag.
test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const MOMENT = '[data-region="moment"]';

test('a 404 outside /tv and /admin is S-03, from the server and from the router', async ({ world, browser }) => {
	const ctx = await browser.newContext({ baseURL: world.baseURL });
	const page = await ctx.newPage();
	expect((await page.goto('/no-such-page'))?.status()).toBe(404);
	await expect(page.locator(MOMENT).getByRole('heading', { name: 'Nothing here', exact: true })).toBeVisible();
	// The router's own 404: a link followed on a live page draws the page on the client.
	await page.goto('/?at=theo');
	await page.evaluate(() => {
		const a = Object.assign(document.createElement('a'), { href: '/no-such-page', textContent: 'nowhere' });
		document.body.append(a);
	});
	await page.getByRole('link', { name: 'nowhere' }).click();
	await expect(page.locator(MOMENT).getByRole('heading', { name: 'Nothing here', exact: true })).toBeVisible();
	await ctx.close();
});

test('a failed load outside /tv and /admin is S-02', async ({ world, browser }) => {
	const ctx = await browser.newContext({ baseURL: world.baseURL });
	const page = await ctx.newPage();
	expect((await page.goto('/?at=theo&state=error'))?.status()).toBe(500);
	await expect(page.locator(MOMENT).getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Back to the room' })).toBeVisible();
	await ctx.close();
});

test('a /tv 404 keeps the old page, and an /admin one is the admin error page', async ({ world, browser }) => {
	const ctx = await browser.newContext({ baseURL: world.baseURL });
	const page = await ctx.newPage();
	expect((await page.goto('/tv/no-such-page'))?.status()).toBe(404);
	await expect(page.locator('header').getByRole('heading', { level: 1 })).toHaveText('Not found');
	await expect(page.locator(MOMENT)).toHaveCount(0);
	// Signed out, /admin sends you to its sign-in; signed in, its 404 is admin's own page inside the shell.
	await world.becomeHost(page);
	expect((await page.goto('/admin/no-such-page'))?.status()).toBe(404);
	await expect(page.locator('[data-region="admin-error"]').getByRole('heading', { level: 1 })).toHaveText(
		"That doesn't exist"
	);
	await expect(page.locator(MOMENT)).toHaveCount(0);
	await ctx.close();
});
