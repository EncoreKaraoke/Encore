// #4470 (05 §4.6): the Server admin screens no flow reached, each opened the way the admin gets there, on a real
// build at 390. Settings' rows lead to Sources (A-15), Song-making rules (A-16), Storage (A-13) and Admin access (A-20);
// with no worker, Admin home's link to Workers (A-07). A song made on a fake worker opens from Library (A-11) as Song
// fix (A-12) and as its Song making log (A-24), and Processing metrics (A-23) is the Songs tab's other side. A guest
// kept with a login opens from Accounts (A-17) as their Account (A-18).
import type { Browser, Locator, Page } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { t } from '$lib/copy/en-admin';

const c = t.admin;

async function admin(world: World, browser: Browser): Promise<Page> {
	const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
	await world.becomeHost(page);
	return page;
}
const link = (page: Page, href: string) => page.locator(`a[href="${href}"]:visible`).first();

/** Presses a link until the page is at `to`: a list drawn after the page loads can take a first press as it redraws. */
async function follow(page: Page, target: Locator, to: string | RegExp): Promise<void> {
	await expect(async () => {
		await target.click({ timeout: 5_000 });
		await expect(page).toHaveURL(to, { timeout: 5_000 });
	}).toPass({ timeout: 30_000 });
}

test('Settings leads to Sources, Song-making rules, Storage and Admin access; no worker, Admin home to Workers', async ({
	world,
	browser
}) => {
	const page = await admin(world, browser);
	for (const [href, id] of [
		['/admin/sources', 'A-15'],
		['/admin/rules', 'A-16'],
		['/admin/storage', 'A-13'],
		['/admin/access', 'A-20']
	] as const) {
		await page.goto('/admin/more');
		await follow(page, link(page, href), href);
		await expectScreen(page, id);
	}
	await page.goto('/admin');
	await expectScreen(page, 'A-06');
	await follow(page, link(page, '/admin/workers'), '/admin/workers');
	await expectScreen(page, 'A-07');
	await expect(page.getByText(c.workers.empty.title)).toBeVisible();
});

test('Library opens a made song as Song fix and as its log; the Songs tab switches to Processing metrics', async ({
	world,
	browser
}) => {
	test.setTimeout(120_000);
	const worker = await startFakeWorker(world);
	try {
		const phone = await world.openPhone('Sam');
		const title = await readySong(world, phone, 'caroline');
		const page = await admin(world, browser);
		await page.goto('/admin/library');
		await expectScreen(page, 'A-11');
		const row = page.locator('li[data-song]', { hasText: title });
		await follow(page, row.locator('a.tx'), /\/admin\/library\/./);
		await expectScreen(page, 'A-12');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);

		await page.goBack();
		await expectScreen(page, 'A-11');
		await follow(page, row.getByRole('link', { name: c.library.log }), /\/admin\/metrics\/./);
		await expectScreen(page, 'A-24');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);

		await page.goto('/admin/library');
		await follow(page, page.getByRole('link', { name: c.parts.songsSwitch.metrics }), '/admin/metrics');
		await expectScreen(page, 'A-23');
	} finally {
		await worker.stop();
	}
});

test('Accounts opens a guest kept with a login as their Account', async ({ world, browser }) => {
	const phone = await world.openPhone('Theo');
	expect((await phone.request.post('/api/me/keep')).status()).toBe(200);
	const login = { username: `theo_${Math.random().toString(36).slice(2, 8)}`, password: 'singalong42' };
	expect((await phone.request.put('/api/me/password', { data: login })).status()).toBe(200);
	const page = await admin(world, browser);
	await page.goto('/admin/more');
	await follow(page, link(page, '/admin/accounts'), '/admin/accounts');
	await expectScreen(page, 'A-17');
	const row = page.locator('[data-region="accounts"] li', { hasText: 'Theo' });
	await follow(page, row.getByRole('link'), /\/admin\/accounts\/./);
	await expectScreen(page, 'A-18');
	await expect(page.getByRole('heading', { level: 1 })).toContainText('Theo');
	await expect(page.getByRole('switch', { name: c.account.power.row })).toBeVisible();
});
