// A-20 Admin access (#2098, D-30) on a real build: sign out here and everywhere, the Admin link
// (masked, Show, Copy, auto-hide, no-store), a new admin key, Use my login, a login session's own rows, the primary
// action in view, and who may reach the page and the link.
// shortcut: AT-08 parity runs in the parity project, with A-20's prototype frame.
import type { Browser, BrowserContextOptions, Page } from '@playwright/test';
import { join } from 'node:path';
import { test, expect, type World } from '../../world/fixtures';
import { TEST_HOST_KEY } from '../../world/core';
import { toast, toastSaying } from '../../world/toast';
import { jump } from '../../world/clock';
import { setBigText } from '../../../parity/quality';
import { t } from '$lib/copy/en-admin';

const a = t.admin.access;
const power = t.admin.account.power;
const SHOTS = process.env.ADMIN_SHOTS;
const PHONE = { width: 390, height: 844 };
const PW = 'singalong42';

const minted = (world: World) => {
	const key = /Admin link: \S+#k=(\S+)/.exec(world.core.log())?.[1];
	expect(key, 'the boot log prints the minted key').toBeTruthy();
	return key!;
};
async function context(browser: Browser, world: World, o: BrowserContextOptions = {}): Promise<Page> {
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: PHONE, ...o });
	return ctx.newPage();
}
async function signIn(page: Page, key: string): Promise<void> {
	expect((await page.request.post('/api/admin/session', { data: { key } })).status()).toBe(200);
}
async function open(page: Page): Promise<void> {
	await page.goto('/admin/access');
	await expect(page.getByRole('heading', { level: 1, name: a.title })).toBeVisible();
}
const signedIn = async (page: Page) =>
	((await page.request.get('/api/admin/session').then((r) => r.json())) as { data: { signedIn: boolean } }).data
		.signedIn;
const confirm = (page: Page, yes: string) => page.getByRole('alertdialog').getByRole('button', { name: yes }).click();
/** This browser's Sign out, not Sign out everywhere (whose name starts the same). */
const signOutHere = new RegExp(`^${a.browser.signOut}(?!${a.all.everywhere.slice(a.browser.signOut.length)})`);
const linkCode = (page: Page) => page.locator('[data-region="admin-link"] code');

/** A guest kept on their phone with a login, so "Use my login" has a login to turn on. */
async function withLogin(page: Page, world: World, name: string): Promise<string> {
	await world.joinAs(page, name);
	expect((await page.request.post('/api/me/keep')).status()).toBe(200);
	const username = `${name.toLowerCase()}_${Math.random().toString(36).slice(2, 8)}`;
	expect((await page.request.put('/api/me/password', { data: { username, password: PW } })).status()).toBe(200);
	return username;
}

test.describe('a minted key', () => {
	test.use({ coreEnv: { ENCORE_ADMIN_TOKEN: '' } });

	test('A-20: signed out it sends you to sign in; a guest gets neither the page nor the link', async ({
		world,
		browser
	}) => {
		const out = await context(browser, world);
		await out.goto('/admin/access');
		await expect(out.getByRole('heading', { level: 1, name: a.title })).toHaveCount(0);
		const guest = await world.openPhone('Gus');
		const link = await guest.request.get('/api/admin/link');
		expect([401, 403]).toContain(link.status());
		expect(await link.text()).not.toContain(minted(world));
	});

	test('A-20-AT-01: Sign out ends this browser only, and Back does not return to Admin', async ({ world, browser }) => {
		const key = minted(world);
		const page = await context(browser, world);
		const other = await context(browser, world);
		await signIn(page, key);
		await signIn(other, key);
		await page.goto('/admin/more');
		await open(page);
		if (SHOTS) await page.screenshot({ path: join(SHOTS, 'a20-access-p390.png'), fullPage: true });
		await page.getByRole('button', { name: signOutHere }).click();
		await expect(page).toHaveURL(/\/admin\/sign-in/);
		await expect(toast(page).getByText(a.signedOut)).toBeVisible();
		await page.goBack();
		await expect(page).not.toHaveURL(/\/admin\/access/);
		expect(await signedIn(page)).toBe(false);
		expect(await signedIn(other)).toBe(true);
	});

	test('A-20-AT-02: Sign out everywhere asks with the count, then every session ends', async ({ world, browser }) => {
		const key = minted(world);
		const page = await context(browser, world);
		const other = await context(browser, world);
		await signIn(page, key);
		await signIn(other, key);
		await open(page);
		await expect(page.getByText(a.all.open(2))).toBeVisible();
		await page.getByRole('button', { name: new RegExp(`^${a.all.everywhere}`) }).click();
		await expect(page.getByRole('alertdialog')).toContainText(a.everywhere.body(2, 'laptop'));
		await confirm(page, a.everywhere.yes);
		await expect(page).toHaveURL(/\/admin\/sign-in$/);
		await expect(page.getByText(t.admin.signIn.expiredTitle)).toHaveCount(0);
		expect(await signedIn(page)).toBe(false);
		expect(await signedIn(other)).toBe(false);
	});

	test('A-20-AT-03: the link is masked, Show reveals it and hides it again, Copy copies it masked; never cached', async ({
		world,
		browser
	}) => {
		const key = minted(world);
		const page = await context(browser, world, { permissions: ['clipboard-read', 'clipboard-write'] });
		await signIn(page, key);
		const res = await page.request.get('/api/admin/link');
		expect(res.headers()['cache-control']).toBe('no-store');
		await page.clock.install();
		await open(page);
		await expect(linkCode(page)).toHaveText(/\/admin#k=ADMIN-KEY-•+$/);
		await expect(linkCode(page)).not.toContainText(key);
		// Copy, masked: the clipboard has the full link and the page still shows none of it.
		await page.getByRole('button', { name: a.key.copy }).click();
		await expect(page.getByRole('button', { name: a.key.copied })).toBeVisible();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`#k=${key}`);
		await expect(linkCode(page)).not.toContainText(key);
		// Show, then the 30 s auto-hide.
		const show = page.getByRole('button', { name: a.key.show });
		await show.click();
		await expect(linkCode(page)).toContainText(key);
		await expect(page.getByRole('button', { name: a.key.hide })).toHaveAttribute('aria-pressed', 'true');
		await jump(page, 31_000);
		await expect(linkCode(page)).not.toContainText(key);
		// Shown, then leaving the page drops it; nothing of it in storage or the URL.
		await show.click();
		await expect(linkCode(page)).toContainText(key);
		const kept = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }) + location.href);
		expect(kept).not.toContain(key);
		await page.getByRole('link', { name: a.help.row }).click();
		await expect(page).toHaveURL(/\/admin\/key$/);
		await page.goBack();
		await expect(linkCode(page)).not.toContainText(key);
	});

	test('A-20-AT-04: a new admin key asks first, the old link stops working, other sessions end, this one stays', async ({
		world,
		browser
	}) => {
		const key = minted(world);
		const page = await context(browser, world);
		const other = await context(browser, world);
		await signIn(page, key);
		await signIn(other, key);
		await open(page);
		await page.getByRole('button', { name: new RegExp(`^${a.key.newKey}`) }).click();
		await expect(page.getByRole('alertdialog')).toContainText(a.newKeyConfirm.body);
		await confirm(page, a.newKeyConfirm.yes);
		await expect(toastSaying(page, a.newKeyConfirm.done)).toBeVisible();
		expect(await signedIn(page)).toBe(true);
		expect(await signedIn(other)).toBe(false);
		const stale = await context(browser, world);
		expect((await stale.request.post('/api/admin/session', { data: { key } })).status()).not.toBe(200);
	});

	test('A-20-AT-05, AT-06: Use my login asks with the grants, then the login opens Admin; off asks and Undoes', async ({
		world,
		browser
	}) => {
		const key = minted(world);
		const page = await context(browser, world);
		const username = await withLogin(page, world, 'Ruth');
		await signIn(page, key);
		await open(page);
		const toggle = page.getByRole('switch', { name: a.useLogin.label });
		await toggle.click();
		const dialog = page.getByRole('alertdialog');
		await expect(dialog).toContainText(power.title('Ruth'));
		for (const g of power.grants) await expect(dialog).toContainText(g);
		await confirm(page, power.yes('Ruth'));
		await expect(toast(page).getByText(power.on('Ruth'))).toBeVisible();
		await expect(toggle).toHaveAttribute('aria-checked', 'true');

		// AT-06: the login alone opens Admin, and its This browser rows say so, with no Sign out to call.
		const asRuth = await context(browser, world);
		const login = await asRuth.request.post('/api/account/login', { data: { username, password: PW } });
		expect(login.status()).toBe(200);
		await open(asRuth);
		await expect(asRuth.getByText(a.browser.viaLogin('Ruth'))).toBeVisible();
		await expect(asRuth.getByRole('button', { name: signOutHere })).toHaveCount(0);
		await expect(asRuth.getByRole('link', { name: new RegExp(`^${a.browser.stopLogin}`) })).toBeVisible();
		// #3812: the link and a new key are the key session's alone. The reason shows once, under Make a new admin
		// key; Show and Copy give it as a tap toast.
		const linkRow = asRuth.locator('[data-region="admin-link"]');
		for (const name of [a.key.show, a.key.copy])
			await expect(linkRow.getByRole('button', { name })).toHaveAttribute('aria-disabled', 'true');
		await expect(asRuth.getByText(a.key.keyOnly).filter({ visible: true })).toHaveCount(1);
		if (SHOTS) {
			await asRuth.setViewportSize({ width: 1280, height: 900 });
			await asRuth.screenshot({ path: join(SHOTS, 'a20-login-1280.png'), fullPage: true });
		}

		// Off, on the key's browser: the self-off confirm, then Undo puts it back.
		await toggle.click();
		await expect(dialog).toContainText(power.stopTitle);
		await confirm(page, power.stopYes);
		await expect(toggle).toHaveAttribute('aria-checked', 'false');
		await page.getByRole('button', { name: t.admin.library.undo }).click();
		await expect(toggle).toHaveAttribute('aria-checked', 'true');
	});

	test('A-20-AT-07: Sign out everywhere is within a screen at 320 × 640 at 130 %, and in view at 1024 × 768', async ({
		world,
		browser
	}) => {
		const key = minted(world);
		const small = await context(browser, world, { viewport: { width: 320, height: 640 } });
		await signIn(small, key);
		await open(small);
		await setBigText(small, true);
		const row = small.getByRole('button', { name: new RegExp(`^${a.all.everywhere}`) });
		const top = await row.evaluate((el) => el.getBoundingClientRect().top);
		expect(top).toBeLessThan(640 * 2);
		const wide = await context(browser, world, { viewport: { width: 1024, height: 768 } });
		await signIn(wide, key);
		await open(wide);
		await expect(wide.getByRole('button', { name: new RegExp(`^${a.all.everywhere}`) })).toBeInViewport();
		if (SHOTS) await wide.screenshot({ path: join(SHOTS, 'a20-access-1024.png'), fullPage: true });
	});
});

test.describe('a fixed key (ENCORE_ADMIN_TOKEN)', () => {
	test('A-20-AT-04 (fixed): no link to show, and a new key is off with its reason; the API refuses with 409', async ({
		world,
		browser
	}) => {
		const page = await context(browser, world);
		await signIn(page, TEST_HOST_KEY);
		await open(page);
		await expect(page.getByText(a.key.fixed)).toBeVisible();
		await expect(page.getByRole('button', { name: a.key.show })).toHaveCount(0);
		await expect(page.getByText(a.key.newKeyFixed)).toBeVisible();
		expect((await page.request.post('/api/admin/key/rotate')).status()).toBe(409);
	});
});
