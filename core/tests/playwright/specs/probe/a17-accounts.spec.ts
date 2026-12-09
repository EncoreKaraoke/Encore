// ENC-ADMM-517 (A-17 Accounts, D-46; #2096) on a real build: the saved accounts, each a link to its A-18, which owns
// admin power (#3873).
// shortcut: no fixtures run in this build, so AT-01's six-row default, AT-02's empty fixture and AT-05's parity land
// with the fixture-backed probes.
import type { Browser, Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { TEST_HOST_KEY } from '../../world/core';
import { t } from '$lib/copy/en-admin';

const PW = 'singalong42';

/** A guest kept on their phone with a login, so the switch is theirs to have. */
async function withLogin(world: World, name: string): Promise<{ phone: Page; username: string }> {
	const phone = await world.openPhone(name);
	expect((await phone.request.post('/api/me/keep')).status()).toBe(200);
	const username = `${name.toLowerCase()}_${Math.random().toString(36).slice(2, 8)}`;
	expect((await phone.request.put('/api/me/password', { data: { username, password: PW } })).status()).toBe(200);
	return { phone, username };
}

async function adminPage(browser: Browser, world: World, signIn: (page: Page) => Promise<void>): Promise<Page> {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 390, height: 844 } });
	const page = await context.newPage();
	await signIn(page);
	await page.goto('/admin/accounts');
	await expect(page.getByRole('heading', { level: 1, name: t.admin.accounts.title })).toBeVisible();
	return page;
}
const withKey = (page: Page) =>
	page.request.post('/api/admin/session', { data: { key: TEST_HOST_KEY } }).then((r) => expect(r.status()).toBe(200));
const row = (page: Page, name: string) => page.locator('[data-region="accounts"] li', { hasText: name });
/** The PR's frames: A17_SHOTS=<dir> writes them; any other run skips this. */
const shot = async (page: Page, name: string) => {
	const dir = process.env.A17_SHOTS;
	if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
};

test('A-17 on a normal box: signed out it sends you to sign in; signed in, Back is the More hub', async ({
	world,
	browser
}) => {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 390, height: 844 } });
	const page = await context.newPage();
	await page.goto('/admin/accounts');
	await expect(page).toHaveURL(new RegExp(`next=${encodeURIComponent('/admin/accounts')}`));
	await expect(page.getByRole('heading', { level: 1, name: t.admin.accounts.title })).toHaveCount(0);
	await withKey(page);
	await page.goto('/admin/accounts');
	await expect(page.getByRole('heading', { level: 1, name: t.admin.accounts.title })).toBeVisible();
	const back = page.getByRole('main').getByRole('link', { name: t.admin.more.title, exact: true });
	await expect(back).toHaveAttribute('href', '/admin/more');
});

test('A-17: tonight’s room host who isn’t an admin gets neither the page nor admin power', async ({
	world,
	browser
}) => {
	await withLogin(world, 'Theo');
	const key = await adminPage(browser, world, withKey);
	const theoId = await row(key, 'Theo').getAttribute('data-account');
	const alex = await world.openPhone('Alex');
	// Being the room's host (D-02) is no admin power (A-18 §5).
	expect((await alex.request.post('/api/room/host')).status()).toBe(200);
	await alex.goto('/admin/accounts');
	await expect(alex).toHaveURL(new RegExp(`next=${encodeURIComponent('/admin/accounts')}`));
	await expect(alex.getByRole('heading', { level: 1, name: t.admin.accounts.title })).toHaveCount(0);
	const list = await alex.request.get('/api/admin/accounts');
	expect(list.status()).toBe(403);
	for (const on of [true, false]) {
		const res = await alex.request.put(`/api/admin/accounts/${theoId}/admin`, { data: { on } });
		expect(res.status(), `on: ${on}`).toBe(403);
		expect(await res.json()).toMatchObject({ ok: false, code: 'admin_only' });
	}
});

test.describe('the accounts page', () => {
	test('A-17 gate: signed out, /admin/accounts lands on sign-in', async ({ world, browser }) => {
		const context = await browser.newContext({ baseURL: world.baseURL });
		const page = await context.newPage();
		await page.goto('/admin/accounts');
		await expect(page).toHaveURL(`${world.baseURL}/admin/sign-in?next=${encodeURIComponent('/admin/accounts')}`);
	});
});

test('A-17 (#3873): a row opens its account, has no switch (A-18 owns admin power), and the list is newest first', async ({
	world,
	browser
}) => {
	test.setTimeout(120_000);
	await withLogin(world, 'Jo');
	await withLogin(world, 'Theo');
	const admin = await adminPage(browser, world, withKey);
	// AT-03: the row opens Theo's account.
	await expect(row(admin, 'Theo').getByRole('link')).toHaveAttribute('href', /\/admin\/accounts\/[^/]+$/);
	await expect(row(admin, 'Theo')).toContainText(t.admin.accounts.meta(1, true, ''));
	await expect(admin.locator('[data-region="accounts"]').getByRole('switch')).toHaveCount(0);
	// §5: last seen, newest first.
	const names = await admin.locator('[data-region="accounts"] li').allTextContents();
	expect(names.findIndex((n) => n.includes('Theo'))).toBeLessThan(names.findIndex((n) => n.includes('Jo')));
	await shot(admin, 'a17-390');
});

test('A-17 (#2096): from a password session, giving admin power is refused by the server, needing the key', async ({
	world,
	browser
}) => {
	test.setTimeout(120_000);
	const theo = await withLogin(world, 'Theo');
	await withLogin(world, 'Jo');
	// The key gives Theo admin power; Theo's login then opens Admin on another browser.
	const key = await adminPage(browser, world, withKey);
	const theoId = await row(key, 'Theo').getAttribute('data-account');
	expect((await key.request.put(`/api/admin/accounts/${theoId}/admin`, { data: { on: true } })).status()).toBe(200);
	const asTheo = await adminPage(browser, world, async (page) => {
		const res = await page.request.post('/api/account/login', { data: { username: theo.username, password: PW } });
		expect(res.status()).toBe(200);
	});
	// A forced on for Jo is refused, needing the key.
	const joId = await row(asTheo, 'Jo').getAttribute('data-account');
	const forced = await asTheo.request.put(`/api/admin/accounts/${joId}/admin`, { data: { on: true } });
	expect(forced.status()).toBe(403);
	expect(await forced.json()).toMatchObject({ ok: false, code: 'forbidden', detail: { need: 'key' } });
});
