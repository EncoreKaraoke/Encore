// A-21 About this box (#2143) on a real core: the version and env-only settings, the fixed admin key as "Set" and
// never its value, quality(page) at the issue's three sizes, and the More and nav rows that open it.
import type { Browser, Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { TEST_HOST_KEY } from '../../world/core';
import { formatFailures, quality, setBigText, watchQuality } from '../../../parity/quality';
import { t } from '$lib/copy/en-admin';

const a = t.admin.about;

async function admin(world: World, browser: Browser, viewport: { width: number; height: number }): Promise<Page> {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport });
	const page = await context.newPage();
	await world.becomeHost(page);
	return page;
}

const SIZES = [
	{ name: 'p390', viewport: { width: 390, height: 844 }, text: 100 },
	{ name: 'p320', viewport: { width: 320, height: 700 }, text: 130 },
	{ name: 'l1280', viewport: { width: 1280, height: 800 }, text: 100 }
] as const;

for (const size of SIZES)
	test(`A-21 at ${size.name}, text ${size.text} %: the settings, the key only as Set, quality(page)`, async ({
		world,
		browser
	}, testInfo) => {
		const page = await admin(world, browser, size.viewport);
		await watchQuality(page);
		await page.goto('/admin/about');
		await expect(page.getByRole('heading', { level: 1, name: a.title })).toBeVisible();
		const about = page.locator('[data-region="admin-about"]');
		for (const label of [a.version, a.listens, a.join, a.data, a.media, a.adminKey, a.cap])
			await expect(about.getByText(label, { exact: true })).toBeVisible();
		// The harness core runs on a fixed admin key: the row says so, and the page never carries the key.
		await expect(about.getByText(`${a.set} (ENCORE_ADMIN_TOKEN)`, { exact: true })).toBeVisible();
		expect(await page.content()).not.toContain(TEST_HOST_KEY);
		if (size.text === 130) await setBigText(page, true);
		const failures = await quality(page, { surface: 'admin' });
		expect(failures, formatFailures(failures)).toEqual([]);
		await page.screenshot({ path: testInfo.outputPath(`a21-${size.name}-t${size.text}.png`), fullPage: true });
	});

test("A-21 is the admin's only: a guest's phone never gets the page", async ({ world }) => {
	const guest = await world.openPhone('Ana');
	await guest.goto('/admin/about');
	await expect(guest.getByRole('heading', { level: 1, name: a.title })).toHaveCount(0);
	expect(await guest.content()).not.toContain('ENCORE_ADMIN_TOKEN');
});

test('A-21 opens from the More hub on the phone and from the nav on the laptop', async ({ world, browser }) => {
	const phone = await admin(world, browser, { width: 390, height: 844 });
	await phone.goto('/admin/more');
	await phone.getByRole('link', { name: new RegExp(`^${t.admin.more.about}`) }).click();
	await expect(phone).toHaveURL(`${world.baseURL}/admin/about`);
	const laptop = await admin(world, browser, { width: 1280, height: 800 });
	await laptop.goto('/admin');
	const nav = laptop.locator('nav').filter({ has: laptop.getByRole('link', { name: /^Storage/ }) });
	await nav.getByRole('link', { name: new RegExp(`^${t.admin.shell.rows.about}`) }).click();
	await expect(laptop).toHaveURL(`${world.baseURL}/admin/about`);
	await expect(nav.getByRole('link', { name: new RegExp(`^${t.admin.shell.rows.about}`) })).toHaveAttribute(
		'aria-current',
		'page'
	);
});
