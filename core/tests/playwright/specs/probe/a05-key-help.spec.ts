// A-05 Where's my admin key? on a real build, previewed (DL-BLD-58): AT-01 to AT-05, and quality(page) at the 7 sizes.
// The test core always sets ENCORE_ADMIN_TOKEN, so signed in it is the fixed-key box (AT-05).
import type { Browser, Page } from '@playwright/test';
import { join } from 'node:path';
import { test, expect, type World } from '../../world/fixtures';
import { TEST_HOST_KEY } from '../../world/core';
import { formatFailures, quality, setBigText, watchQuality } from '../../../parity/quality';
import { t } from '$lib/copy/en-admin';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const k = t.admin.keyHelp;
const SHOTS = process.env.ADMIN_SHOTS;
const COMMANDS = [k.s1.cmd, k.s2.cmd, k.s3.cmd];

async function fresh(browser: Browser, world: World, viewport = { width: 390, height: 844 }): Promise<Page> {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport });
	return context.newPage();
}
const pageOf = (page: Page) => page.locator('[data-region="admin-key-help"]');

test('A-05-AT-01, AT-03: signed out it renders with "Admin sign-in"; signed in "Admin access", More current; no key', async ({
	world,
	browser
}) => {
	const out = await fresh(browser, world);
	const res = await out.goto('/admin/key');
	expect(res?.status()).toBe(200);
	await expect(out).toHaveURL(`${world.baseURL}/admin/key`);
	await expect(out.getByRole('heading', { level: 1, name: k.title })).toBeVisible();
	await expect(pageOf(out).getByRole('link', { name: k.backSignedOut })).toHaveAttribute('href', '/admin/sign-in');
	await expect(out.locator('[data-region="admin-dock"]')).toHaveCount(0);

	const host = await fresh(browser, world);
	await world.becomeHost(host);
	await host.goto('/admin/key');
	await expect(pageOf(host).getByRole('link', { name: k.backSignedIn })).toHaveAttribute('href', '/admin/access');
	await expect(
		host.getByRole('navigation', { name: t.admin.shell.tabsLabel }).getByRole('link', { name: /^More/ })
	).toHaveAttribute('aria-current', 'page');
	// AT-05: this box's key is fixed.
	await expect(pageOf(host)).toContainText(`${k.s2.line[2]} ${k.fixedNote}`);
	await expect(pageOf(out)).not.toContainText(k.fixedNote);
	// AT-03: no key in the DOM but the sample's placeholder.
	for (const p of [out, host]) {
		const html = await p.content();
		expect(html).not.toContain(TEST_HOST_KEY);
		expect(html.match(/#k=([^"<\s]+)/g) ?? []).toEqual(['#k=ADMIN-KEY-EXAMPLE']);
	}
});

test('A-05-AT-02: each Copy puts its exact command on the clipboard and reads "Copied"', async ({ world, browser }) => {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 390, height: 844 } });
	await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: world.baseURL });
	const page = await context.newPage();
	await page.goto('/admin/key', { waitUntil: 'networkidle' });
	const copies = pageOf(page).getByRole('button', { name: t.admin.copy.label });
	await expect(copies).toHaveCount(COMMANDS.length);
	for (const [i, cmd] of COMMANDS.entries()) {
		const button = pageOf(page)
			.locator('[data-command]')
			.filter({ has: page.getByRole('button') })
			.nth(i);
		await button.getByRole('button').click();
		await expect(button.getByRole('button')).toHaveText(t.admin.copy.done);
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(cmd);
	}
});

test('ADM-SH-22: with no clipboard (as on plain http) Copy selects the command and says "Selected", not "Copied"', async ({
	world,
	browser
}) => {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 390, height: 844 } });
	// 127.0.0.1 is a secure context, so the plain-http case is the clipboard API being absent.
	await context.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
	const page = await context.newPage();
	await page.goto('/admin/key', { waitUntil: 'networkidle' });
	const first = pageOf(page).locator('[data-command="key-c1"]');
	await first.getByRole('button').click();
	await expect(first.getByRole('button')).toHaveText(t.admin.copy.selected);
	expect(await page.evaluate(() => getSelection()?.toString())).toBe(k.s1.cmd);
});

test.describe('a minted key', () => {
	// No ENCORE_ADMIN_TOKEN: the box makes its own key at boot and prints it in the log, where a test can read it.
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1', ENCORE_ADMIN_TOKEN: '' } });

	test('A-05 §5: signed in, the page asks no admin API (so never gets the key) and shows no fixed-key note', async ({
		world,
		browser
	}) => {
		const minted = /Admin link: \S+#k=(\S+)/.exec(world.core.log())?.[1];
		expect(minted, 'the boot log prints the minted key').toBeTruthy();
		const page = await fresh(browser, world);
		expect((await page.request.post('/api/admin/session', { data: { key: minted } })).status()).toBe(200);
		const asked: string[] = [];
		page.on('request', (r) => void (new URL(r.url()).pathname.startsWith('/api/admin/') && asked.push(r.url())));
		await page.goto('/admin/key', { waitUntil: 'networkidle' });
		await expect(pageOf(page).getByRole('link', { name: k.backSignedIn })).toBeVisible();
		await expect(pageOf(page)).toContainText(k.s2.line[2]);
		await expect(pageOf(page)).not.toContainText(k.fixedNote);
		expect(asked, 'no /api/admin/* request, /api/admin/link included').toEqual([]);
		expect(await page.content()).not.toContain(minted!);
	});
});

test('A-05-AT-04: at 320 × 640 at 130 % nothing scrolls sideways and the first Copy is in view', async ({
	world,
	browser
}) => {
	const page = await fresh(browser, world, { width: 320, height: 640 });
	await page.goto('/admin/key');
	await setBigText(page, true);
	if (SHOTS) await page.screenshot({ path: join(SHOTS, 'a05-out-p320-t130-top.png') });
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
	const first = (await pageOf(page).getByRole('button', { name: t.admin.copy.label }).first().boundingBox())!;
	expect(first.y + first.height).toBeLessThanOrEqual(640);
});

const SIZES = [
	{ name: 'p320', viewport: { width: 320, height: 640 }, text: 100 },
	{ name: 'p320', viewport: { width: 320, height: 640 }, text: 130 },
	{ name: 'p390', viewport: { width: 390, height: 844 }, text: 100 },
	{ name: 'p390', viewport: { width: 390, height: 844 }, text: 130 },
	{ name: 'l1024', viewport: { width: 1024, height: 768 }, text: 100 },
	{ name: 'l1280', viewport: { width: 1280, height: 800 }, text: 100 },
	{ name: 'l1440', viewport: { width: 1440, height: 900 }, text: 100 }
] as const;

for (const size of SIZES)
	for (const signedIn of [false, true])
		test(`A-05 quality(page) ${signedIn ? 'signed in' : 'signed out'} at ${size.name}, text ${size.text} %`, async ({
			world,
			browser
		}) => {
			const page = await fresh(browser, world, size.viewport);
			if (signedIn) await world.becomeHost(page);
			await watchQuality(page);
			await page.goto('/admin/key');
			await expect(page.getByRole('heading', { level: 1, name: k.title })).toBeVisible();
			if (size.text === 130) await setBigText(page, true);
			const failures = await quality(page, { surface: 'admin' });
			expect(failures, formatFailures(failures)).toEqual([]);
			const who = signedIn ? 'in' : 'out';
			if (SHOTS) await page.screenshot({ path: join(SHOTS, `a05-${who}-${size.name}-t${size.text}.png`) });
		});
