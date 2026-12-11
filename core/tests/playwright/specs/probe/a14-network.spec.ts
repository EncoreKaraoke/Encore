// A-14 Network and joining (#2092) on a real build, on a real core: Check again, picking the http address and its
// Undo, a new room code behind its confirm, Check again in view at 320 × 640 at 130 %, and who may change the address.
// shortcut: AT-4's TV and old-code halves are the room-code route's (rooms code tests); AT-6 parity runs in the parity
// project.
import type { Browser, Page } from '@playwright/test';
import { join } from 'node:path';
import { test, expect, type World } from '../../world/fixtures';
import { setBigText } from '../../../parity/quality';
import { t } from '$lib/copy/en-admin';
import { NO_LAN } from '../../world/core';
import { toast } from '../../world/toast';

// The address here is the one this browser opened, or the one a test sets; the world's stand-in LAN would add one
// nothing answers at.
test.use({ coreEnv: NO_LAN });

const n = t.admin.network;
const SHOTS = process.env.ADMIN_SHOTS;
const PHONE = { width: 390, height: 844 };
const PROXY = 'https://encore.example.local';

async function admin(world: World, browser: Browser, viewport = PHONE): Promise<Page> {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport });
	const page = await context.newPage();
	await world.becomeHost(page);
	return page;
}
const checkAgain = (page: Page) => page.getByRole('button', { name: n.check });
/** Saves the address this browser opened, which both checks reach; with none the page has no check or QR (#5197). */
async function joinHere(world: World, page: Page) {
	expect((await page.request.put('/api/admin/network', { data: { joinOrigin: world.baseURL } })).status()).toBe(200);
}

test('A-14-AT-01: Check again says Checking…, then the browser and the box both reach the address', async ({
	world,
	browser
}) => {
	const page = await admin(world, browser);
	await joinHere(world, page);
	// The page checks from this browser on open, so it never shows a reach it hasn't tested.
	const checks = page.waitForRequest((r) => r.url().endsWith('/api/admin/network/check'));
	await page.goto('/admin/network');
	await expect(page.getByRole('heading', { level: 1, name: n.title })).toBeVisible();
	await checks;
	await expect(page.getByText(/^Checked at /)).toBeVisible();
	// The check on open toasts nothing: the chip alone says it. Only the button's pass toasts.
	await expect(page.getByText(n.reach.ok, { exact: true })).toHaveCount(1);
	// Held, the check shows "Checking…" once (the busy button), not on a chip as well.
	let release = () => {};
	const held = new Promise<void>((r) => (release = r));
	await page.route('**/api/admin/network/check', async (route) => (await held, route.continue()));
	await checkAgain(page).click();
	await expect(page.getByText(n.checking)).toHaveCount(1);
	release();
	await expect(page.getByText(n.reach.ok, { exact: true }).last()).toBeVisible();
	await expect(page.getByText(/^Checked at /)).toBeVisible();
	if (SHOTS) await page.screenshot({ path: join(SHOTS, 'a14-network-p390.png'), fullPage: true });
});

// The hermetic network gives the box no LAN address to offer, so the page's first read lists one beside the proxy;
// the pick and its Undo are real PUTs.
const HTTP = 'http://192.168.1.20:3000';
test('A-14-AT-02: picking the http address shows the plain-http check; Undo puts https back', async ({
	world,
	browser
}) => {
	const page = await admin(world, browser);
	expect((await page.request.put('/api/admin/network', { data: { joinOrigin: PROXY } })).status()).toBe(200);
	let first = true;
	await page.route('**/api/admin/network', async (route) => {
		if (!first || route.request().method() !== 'GET') return route.continue();
		first = false;
		const real = await (await route.fetch()).json();
		const options = [...real.data.options, { origin: HTTP, kind: 'lan' }];
		await route.fulfill({ json: { ...real, data: { ...real.data, options } } });
	});
	const opened = page.waitForResponse((r) => r.url().endsWith('/api/admin/network/check'));
	await page.goto('/admin/network');
	await expect(page.getByText(n.https.ok, { exact: true })).toBeVisible();
	await opened;
	// Phones now use the picked address, so this browser checks that one.
	const recheck = page.waitForRequest((r) => r.url().endsWith('/api/admin/network/check'));
	await page.getByRole('radio', { name: new RegExp(`^${HTTP}`) }).click();
	await recheck;
	await expect(page.getByText(n.address.saved, { exact: true })).toBeVisible();
	await expect(page.getByText(n.https.http, { exact: true })).toBeVisible();
	await expect(page.getByText(n.https.httpLine)).toBeVisible();
	if (SHOTS) await page.screenshot({ path: join(SHOTS, 'a14-http-p390.png'), fullPage: true });
	await page.getByRole('button', { name: t.admin.library.undo }).click();
	await expect(page.getByText(n.https.ok, { exact: true })).toBeVisible();
	// One address left is no choice: the radios go. The QR card carries the address either way (#3877).
	await expect(page.getByRole('radio')).toHaveCount(0);
	await expect(page.locator('.qr .url')).toHaveText(new URL(PROXY).host);
	await expect(page.locator('.qr .caption')).toHaveText(n.newCode.group);
});

// #5280: a box with no address offers the one this browser used. The world opens core by a container name, which is
// never offered, so the first read names a LAN address as a phone's browser would have; Use is the real PUT.
for (const viewport of [PHONE, { width: 320, height: 640 }])
	test(`A-14-AT-07: with no address, Use {this browser's address} saves it and Phones joining reads Ready (${viewport.width})`, async ({
		world,
		browser
	}) => {
		const page = await admin(world, browser, viewport);
		let first = true;
		await page.route('**/api/admin/network', async (route) => {
			if (!first || route.request().method() !== 'GET') return route.continue();
			first = false;
			const real = await (await route.fetch()).json();
			expect(real.data.joinOrigin).toBe('');
			await route.fulfill({ json: { ...real, data: { ...real.data, options: [{ origin: HTTP, kind: 'here' }] } } });
		});
		await page.goto('/admin/network');
		const use = page.getByRole('button', { name: n.reach.use(new URL(HTTP).host) });
		await expect(page.getByText(n.reach.none, { exact: true })).toBeVisible();
		await expect(use).toBeInViewport();
		await expect(page.getByText(n.reach.noneLine)).toHaveCount(0);
		if (SHOTS) await page.screenshot({ path: join(SHOTS, `a14-use-p${viewport.width}.png`), fullPage: true });
		await use.click();
		await expect(page.getByText(n.address.saved, { exact: true })).toBeVisible();
		await expect(page.getByRole('button', { name: t.admin.library.undo })).toBeVisible();
		const checks = await (await page.request.get('/api/room/checks')).json();
		expect(checks.data.find((c: { id: string }) => c.id === 'join').state).toBe('ready');
	});

test('A-14-AT-04: a new room code asks first, then the code changes', async ({ world, browser }) => {
	const page = await admin(world, browser);
	await joinHere(world, page);
	await page.goto('/admin/network');
	const caption = page.locator('.qr .code');
	await expect(caption).toBeVisible();
	const before = await caption.textContent();
	await page.getByRole('button', { name: new RegExp(`^${n.newCode.row}`) }).click();
	const confirm = page.getByRole('alertdialog', { name: n.newCode.title });
	await expect(confirm).toContainText(n.newCode.body);
	await confirm.getByRole('button', { name: n.newCode.yes }).click();
	// The toast on screen: its live region repeats the text (#4704).
	await expect(toast(page).getByText(/^New code /)).toBeVisible();
	await expect(caption).not.toHaveText(before ?? '');
});

test('A-14-AT-05: Check again is in view at 320 × 640 at 130 %', async ({ world, browser }) => {
	const page = await admin(world, browser, { width: 320, height: 640 });
	await joinHere(world, page);
	await page.goto('/admin/network');
	await expect(checkAgain(page)).toBeVisible();
	await setBigText(page, true);
	await expect(checkAgain(page)).toBeInViewport();
});

test('A-14-AT-03: only an admin reaches the page or changes the address', async ({ world, browser }) => {
	const out = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
	await out.goto('/admin/network');
	await expect(out).toHaveURL(/\/admin\/sign-in\?next=/);
	expect((await out.request.put('/api/admin/network', { data: { joinOrigin: PROXY } })).status()).toBe(401);
	const guest = await world.openPhone('Ana');
	await guest.goto('/admin/network');
	await expect(guest.getByRole('heading', { level: 1, name: n.title })).toHaveCount(0);
	expect((await guest.request.put('/api/admin/network', { data: { joinOrigin: PROXY } })).status()).toBe(403);
});
