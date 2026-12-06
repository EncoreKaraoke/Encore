// A-22 Tag songs on a real core: the tagged songs with their chips (none yet on a fresh box), quality(page) at three
// sizes, and the More and nav rows that open it.
import type { Browser, Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { formatFailures, quality, setBigText, watchQuality } from '../../../parity/quality';
import { t } from '$lib/copy/en-admin';

const a = t.admin.tags;
const title = t.admin.shell.rows.tags;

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

test.describe('a library with tagged songs', () => {
	// Song 0 and Song 2 carry tags; Song 1 has none, so it isn't listed.
	// The tuple form: Playwright reads a bare array as `[value, options]`.
	test.use({ madeSongs: 3, madeTags: [[['upbeat', 'disco', 'singalong'], [], ['ballad']], { scope: 'test' }] });

	for (const size of SIZES)
		test(`A-22 at ${size.name}, text ${size.text} %: each tagged song and its chips, Later, quality(page)`, async ({
			world,
			browser
		}, testInfo) => {
			const page = await admin(world, browser, size.viewport);
			await watchQuality(page);
			await page.goto('/admin/tags');
			await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
			await expect(page.getByRole('main').getByText(a.later, { exact: true })).toBeVisible();
			const rows = page.locator('[data-region="admin-tags"] li');
			await expect(rows).toHaveCount(2);
			await expect(rows.nth(0)).toContainText('Song 0');
			for (const chip of ['upbeat', 'disco', 'singalong']) await expect(rows.nth(0).getByText(chip)).toBeVisible();
			await expect(rows.nth(1)).toContainText('Song 2');
			if (size.text === 130) await setBigText(page, true);
			const failures = await quality(page, { surface: 'admin' });
			expect(failures, formatFailures(failures)).toEqual([]);
			await page.screenshot({ path: testInfo.outputPath(`a22-${size.name}-t${size.text}.png`), fullPage: true });
		});
});

test('A-22 with no tags yet says so', async ({ world, browser }) => {
	const page = await admin(world, browser, { width: 390, height: 844 });
	await page.goto('/admin/tags');
	await expect(page.getByRole('heading', { name: a.none })).toBeVisible();
});

test('A-22 opens from the More hub on the phone and from the nav on the laptop', async ({ world, browser }) => {
	const phone = await admin(world, browser, { width: 390, height: 844 });
	await phone.goto('/admin/more');
	await phone.getByRole('link', { name: new RegExp(`^${title}`) }).click();
	await expect(phone).toHaveURL(`${world.baseURL}/admin/tags`);
	const laptop = await admin(world, browser, { width: 1280, height: 800 });
	await laptop.goto('/admin');
	const nav = laptop.locator('nav').filter({ has: laptop.getByRole('link', { name: /^Storage/ }) });
	await nav.getByRole('link', { name: new RegExp(`^${title}`) }).click();
	await expect(laptop).toHaveURL(`${world.baseURL}/admin/tags`);
	await expect(nav.getByRole('link', { name: new RegExp(`^${title}`) })).toHaveAttribute('aria-current', 'page');
});
