// A-04 Admin sign-in on a real build: AT-01 and AT-04 to AT-09, and quality(page) at the 7 sizes.
// AT-02 (the log link) and AT-03 (the link while signed in) are admin-shell.spec.ts's ADM-SH-02 tests. A-06 is not
// built, so "lands on A-06" is today's /admin.
import type { Browser, Page } from '@playwright/test';
import { join } from 'node:path';
import { test, expect, type World } from '../../world/fixtures';
import { TEST_HOST_KEY } from '../../world/core';
import { formatFailures, quality, setBigText, watchQuality } from '../../../parity/quality';
import { t } from '$lib/copy/en-admin';

const s = t.admin.signIn;
const SHOTS = process.env.ADMIN_SHOTS;

async function fresh(browser: Browser, world: World, viewport = { width: 390, height: 844 }): Promise<Page> {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport });
	return context.newPage();
}
const field = (page: Page) => page.getByLabel(s.keyLabel);
const signInButton = (page: Page) => page.getByRole('button', { name: s.submit });

test('A-04-AT-01, AT-09: a wrong key, then the right one; A-06 replaces sign-in in history, with the toast', async ({
	world,
	browser
}) => {
	const page = await fresh(browser, world);
	await page.goto('/');
	await page.goto('/admin');
	await page.waitForURL((u) => u.pathname === '/admin/sign-in');
	await expect(page.getByRole('heading', { level: 1, name: s.title })).toBeVisible();
	await expect(field(page)).toHaveAttribute('type', 'password');
	await expect(field(page)).toHaveAttribute('autocomplete', 'off');
	await expect(field(page)).toHaveAttribute('placeholder', s.keyPlaceholder);

	// Empty asks nothing.
	let posts = 0;
	page.on('request', (r) => void (r.method() === 'POST' && r.url().endsWith('/api/admin/session') && posts++));
	await signInButton(page).click();
	await expect(field(page)).toBeFocused();
	expect(posts).toBe(0);

	await field(page).fill('wrong');
	await signInButton(page).click();
	await expect(page.getByRole('alert')).toHaveText(s.wrongKey);
	await expect(field(page)).toHaveAttribute('aria-invalid', 'true');
	await expect(field(page)).toBeFocused();
	// AT-09: the key is in the input only.
	expect(await page.evaluate(() => document.body.innerText.includes('wrong'))).toBe(false);

	// Show / Hide.
	const show = page.getByRole('button', { name: s.show });
	await show.click();
	await expect(field(page)).toHaveAttribute('type', 'text');
	await expect(page.getByRole('button', { name: s.hide })).toHaveAttribute('aria-pressed', 'true');

	await field(page).fill(TEST_HOST_KEY);
	await signInButton(page).click();
	await page.waitForURL((u) => u.pathname === '/admin');
	// A-04 §6.1: the toast says it, at every width.
	await expect(page.locator('[data-region="toast"]').getByText(/^Signed in until /)).toBeVisible();
	await expect(page.locator('[data-region="admin-dock"]')).toBeVisible();
	// Back leaves Admin: sign-in isn't behind A-06.
	await page.goBack();
	await expect(page).not.toHaveURL(/\/admin\/sign-in/);
});

test('A-04: at 1280 the sign-in toasts Signed in until, and the top bar’s lock says it too (R5-96, ADM-SH-04)', async ({
	world,
	browser
}) => {
	const page = await fresh(browser, world, { width: 1280, height: 800 });
	await page.goto('/admin/sign-in');
	await field(page).fill(TEST_HOST_KEY);
	await signInButton(page).click();
	await page.waitForURL((u) => u.pathname === '/admin');
	await expect(page.locator('[data-region="toast"]').getByText(/^Signed in until /)).toBeVisible();
	// The lock's words are its description; a click opens them (aria-expanded), Esc hides them.
	const lock = page.getByRole('banner').getByRole('button', { name: t.admin.shell.rows.access });
	await expect(lock).toHaveAccessibleDescription(/^Signed in until /);
	await expect(lock).toHaveAttribute('aria-expanded', 'false');
	const tip = page.getByRole('banner').getByRole('tooltip');
	await expect(tip).toBeHidden();
	await lock.click();
	await expect(tip).toBeVisible();
	await expect(lock).toHaveAttribute('aria-expanded', 'true');
	await page.keyboard.press('Escape');
	await expect(tip).toBeHidden();
	await expect(lock).toHaveAttribute('aria-expanded', 'false');
});

test('A-04-AT-04, AT-05: the gate keeps `next`, and a `next` off the box lands on /admin', async ({
	world,
	browser
}) => {
	const page = await fresh(browser, world);
	await page.goto('/admin/storage', { waitUntil: 'networkidle' });
	await expect(page).toHaveURL(`${world.baseURL}/admin/sign-in?next=%2Fadmin%2Fstorage`);
	await field(page).fill(TEST_HOST_KEY);
	await signInButton(page).click();
	await page.waitForURL((u) => u.pathname === '/admin/storage');
	for (const next of ['https://evil.example/', '//evil.example']) {
		const other = await fresh(browser, world);
		// Hydrated before typing: a key typed sooner would go with the page's native post.
		await other.goto(`/admin/sign-in?next=${encodeURIComponent(next)}`, { waitUntil: 'networkidle' });
		await field(other).fill(TEST_HOST_KEY);
		await signInButton(other).click();
		await other.waitForURL((u) => u.pathname === '/admin');
		expect(new URL(other.url()).origin, next).toBe(world.baseURL);
	}
});

test('A-04-AT-06: the guest panel shows no key field until asked, names only the admin, and signed in opens Admin', async ({
	world,
	browser
}) => {
	const page = await fresh(browser, world);
	await page.goto('/admin/sign-in?guest');
	await expect(page.getByRole('heading', { level: 1, name: s.guest.title })).toBeVisible();
	await expect(field(page)).toHaveCount(0);
	const card = page.locator('[data-region="admin-sign-in"]');
	await expect(card.getByRole('link', { name: s.guest.back })).toHaveAttribute('href', '/');
	// No box facts: no worker or storage words anywhere in the page.
	const text = await page.evaluate(() => document.body.innerText);
	for (const word of ['Stage GPU', 'GB', 'worker connected']) expect(text, word).not.toContain(word);
	await page.getByRole('button', { name: s.guest.haveKey }).click();
	await expect(field(page)).toBeVisible();
	await expect(page).toHaveURL(`${world.baseURL}/admin/sign-in`);

	const host = await fresh(browser, world);
	await world.becomeHost(host);
	await host.goto('/admin/sign-in?guest');
	await expect(host.getByRole('link', { name: s.guest.openSignedIn })).toHaveAttribute('href', '/admin');
	// The door has the top bar only: no nav, no dock.
	await expect(host.locator('[data-region="admin-dock"], [data-region="admin-nav"]')).toHaveCount(0);
});

test('A-04-AT-07: ?expired=1 shows the banner with its exact copy', async ({ world, browser }) => {
	const page = await fresh(browser, world);
	await page.goto('/admin/sign-in?expired=1');
	// The page also keeps an empty connection status region from boot (#5253).
	await expect(page.locator('[data-slot="alert"][role="status"]')).toHaveText(s.expiredTitle);
});

test('A-04-AT-08: at 320 × 640 at 130 % Sign in is in view without scrolling; at 1280 × 800 the card is centred', async ({
	world,
	browser
}) => {
	const small = await fresh(browser, world, { width: 320, height: 640 });
	await small.goto('/admin/sign-in');
	await setBigText(small, true);
	const box = (await signInButton(small).boundingBox())!;
	expect(box.y + box.height).toBeLessThanOrEqual(640);
	const wide = await fresh(browser, world, { width: 1280, height: 800 });
	await wide.goto('/admin/sign-in');
	const card = (await wide.locator('[data-region="admin-sign-in"]').boundingBox())!;
	expect(Math.abs(card.x + card.width / 2 - 640)).toBeLessThanOrEqual(1);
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
	for (const [state, path, mainAction] of [
		['form', '/admin/sign-in', 'button[type=submit]'],
		['expired', '/admin/sign-in?expired=1', ''],
		['guest', '/admin/sign-in?guest', '']
	] as const)
		test(`A-04 quality(page): the ${state} at ${size.name}, text ${size.text} %`, async ({ world, browser }) => {
			const page = await fresh(browser, world, size.viewport);
			await watchQuality(page);
			await page.goto(path);
			await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
			if (size.text === 130) await setBigText(page, true);
			// AT-08's in-view rule is the plain form's; the expired banner and the guest panel may scroll.
			const failures = await quality(page, { surface: 'admin', mainAction });
			expect(failures, formatFailures(failures)).toEqual([]);
			if (SHOTS) await page.screenshot({ path: join(SHOTS, `a04-${state}-${size.name}-t${size.text}.png`) });
		});
