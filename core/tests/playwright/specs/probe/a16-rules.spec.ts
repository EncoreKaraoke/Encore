// A-16 Song-making rules (#2094) on a real build, on a real core: the two steppers (the row's own Saved, and the
// cap's toast with its number), a cap that turns a phone away, ENCORE_MAX_PHONES making the row read-only, the bulk re-make through its
// confirm, Better copies being A-09's field, the first stepper in view at 320 × 640, and who may reach it.
// shortcut: AT-02's TV "The party is full" and AT-04's A-23 queue are their own screens' probes (T-01/full, #2099);
// AT-07 parity runs in the parity project.
import type { Browser, Locator, Page } from '@playwright/test';
import { join } from 'node:path';
import { test, expect, type World } from '../../world/fixtures';
import { t } from '$lib/copy/en-admin';
import { t as shared } from '$lib/copy';
import { splitDots } from '$lib/copy/sep';
import { showCode } from '$lib/components/enc/qr/qr';

const r = t.admin.rules;
const SHOTS = process.env.ADMIN_SHOTS;

async function admin(world: World, browser: Browser, viewport = { width: 390, height: 844 }): Promise<Page> {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport });
	const page = await context.newPage();
	await world.becomeHost(page);
	return page;
}
const stepper = (page: Page, label: string) => page.getByRole('group', { name: label });
/** The toast's line is a DotLine (DL-BLD-78, #4111): its dots are `::before`s with empty alt text, so its text is the
 *  items run together. */
const toastSaying = (page: Page, text: string) =>
	page.locator('[data-sonner-toast]').filter({ hasText: splitDots(text).join('') });
/** The row's own Saved (SettingsRow), said once: no toast repeats it. `row` is the SettingsRow (a switch is its row). */
const savedOnce = async (page: Page, row: Locator) => {
	await expect(row.getByRole('status').filter({ hasText: shared.state.saved })).toBeVisible();
	await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
};

test.describe('the rules page', () => {
	test('A-16-AT-01: Processing at once holds at the queue floor of 10; 11 saves with "Saved"; past 20 is "No limit"', async ({
		world,
		browser
	}) => {
		const page = await admin(world, browser);
		await page.goto('/admin/rules');
		const per = stepper(page, r.picking.label);
		await expect(per.locator('output')).toHaveText('10');
		// ENC-NGSET-001 AT-SET-03: the room's Songs in queue (10) is the floor, so Fewer is off and says why.
		await expect(per.getByRole('button', { name: r.fewer })).toBeDisabled();
		await expect(page.locator('.setr', { has: per }).locator('small')).toHaveText(r.picking.atLeast(10));
		if (SHOTS) {
			await page.screenshot({ path: join(SHOTS, 'a16-rules-p390.png'), fullPage: true });
			await page.setViewportSize({ width: 1280, height: 800 });
			await page.screenshot({ path: join(SHOTS, 'a16-rules-w1280.png'), fullPage: true });
			await page.setViewportSize({ width: 390, height: 844 });
		}
		await per.getByRole('button', { name: r.more }).click();
		await expect(per.locator('output')).toHaveText('11');
		await savedOnce(page, page.locator('.setr', { has: per }));
		const perSinger = async () => (await (await page.request.get('/api/admin/rules')).json()).data.perSinger;
		await expect.poll(perSinger).toBe(11);
		for (let i = 0; i < 10; i++) await per.getByRole('button', { name: r.more }).click();
		await expect(per.locator('output')).toHaveText(r.picking.noLimit);
		await expect(per.getByRole('button', { name: r.more })).toBeDisabled();
		await expect.poll(perSinger).toBe(0);
	});

	test('A-16-AT-02: phones default to 20, step by 1, Fewer from 4 is "No limit"; a cap turns the next phone away', async ({
		world,
		browser
	}) => {
		const page = await admin(world, browser);
		await page.goto('/admin/rules');
		const phones = stepper(page, r.rooms.label);
		await expect(phones.locator('output')).toHaveText('20');
		await phones.getByRole('button', { name: r.more }).click();
		await expect(phones.locator('output')).toHaveText('21');
		await expect(toastSaying(page, r.toast.cap(21))).toBeVisible();
		expect((await page.request.put('/api/admin/rules', { data: { maxPhones: 4 } })).status()).toBe(200);
		await page.reload();
		await phones.getByRole('button', { name: r.fewer }).click();
		await expect(phones.locator('output')).toHaveText(r.picking.noLimit);
		await expect(toastSaying(page, r.toast.noCap)).toBeVisible();
		await phones.getByRole('button', { name: r.more }).click();
		await expect(phones.locator('output')).toHaveText('4');
		await expect(toastSaying(page, r.toast.cap(4))).toBeVisible();
		// A full party: 4 phones in, the 5th sees S-11, and nobody already in is removed.
		for (const name of ['Alex', 'Sam', 'Jo', 'Priya']) await world.openPhone(name);
		const fifth = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		await fifth.goto(`/join/${world.code}`);
		await expect(fifth.getByRole('heading', { name: 'This party is full' })).toBeVisible();
		await page.goto('/admin/rules');
		await expect(page.getByText(r.rooms.now(4, 4, showCode(world.code)))).toBeVisible();
	});

	test('A-16-AT-02, ENC-GATE-7: the phones stepper stops at 40', async ({ world, browser }) => {
		const page = await admin(world, browser);
		expect((await page.request.put('/api/admin/rules', { data: { maxPhones: 40 } })).status()).toBe(200);
		await page.goto('/admin/rules');
		const phones = stepper(page, r.rooms.label);
		await expect(phones.locator('output')).toHaveText('40');
		await expect(phones.getByRole('button', { name: r.more })).toBeDisabled();
	});

	test('A-16-AT-04: Re-make asks first with the server’s count, then says how many it queued', async ({
		world,
		browser
	}) => {
		const page = await admin(world, browser);
		const group = { oldModel: { id: 'htdemucs', label: 'HT-Demucs', downloaded: true, rank: 10 }, count: 2 };
		let sent: unknown = null;
		await page.route('**/api/admin/library/remake-bulk/preview', (q) =>
			q.fulfill({ json: { ok: true, data: [group] } })
		);
		await page.route('**/api/admin/library/remake-bulk', (q) => {
			sent = q.request().postDataJSON();
			return q.fulfill({ json: { ok: true, data: { batchId: 'b1', queued: 2 } } });
		});
		await page.goto('/admin/rules');
		await page.getByRole('button', { name: r.bulk.row(2, 'HT-Demucs') }).click();
		const confirm = page.getByRole('alertdialog', { name: r.bulk.confirmTitle(2) });
		await expect(confirm).toContainText(r.bulk.confirmBody);
		await confirm.getByRole('button', { name: r.bulk.yes(2) }).click();
		await expect(toastSaying(page, r.bulk.done(2))).toBeVisible();
		expect(sent).toEqual({ stemsModel: 'htdemucs' });
	});

	test('A-16 §5: with nothing to re-make, the row says every song uses today’s profile', async ({ world, browser }) => {
		const page = await admin(world, browser);
		await page.goto('/admin/rules');
		await expect(page.getByRole('button', { name: r.bulk.rowNone })).toBeDisabled();
		await expect(page.getByText(r.bulkNone)).toBeVisible();
		// #4731: the group's title isn't its row's words again.
		await expect(page.getByRole('heading', { name: r.bulk.title, exact: true })).toBeVisible();
		expect(r.bulk.title).not.toBe(r.bulk.rowNone);
	});

	test('A-16 §5: a preview that didn’t answer leaves the row off until the count is known, and posts nothing', async ({
		world,
		browser
	}) => {
		const page = await admin(world, browser);
		let posts = 0;
		await page.route('**/api/admin/library/remake-bulk/preview', (q) =>
			q.fulfill({ status: 500, json: { ok: false } })
		);
		await page.route('**/api/admin/library/remake-bulk', (q) => (posts++, q.continue()));
		await page.goto('/admin/rules');
		await expect(page.getByRole('button', { name: r.bulk.rowNone })).toBeDisabled();
		await expect(page.getByText(r.loadFailed)).toBeVisible();
		expect(posts).toBe(0);
	});

	test('A-16-AT-05: Better copies here is A-09’s "Make a better copy later"', async ({ world, browser }) => {
		const page = await admin(world, browser);
		await page.goto('/admin/rules');
		const sw = page.getByRole('switch', { name: r.better.label });
		const was = (await sw.getAttribute('aria-checked')) === 'true';
		await sw.click();
		await savedOnce(page, sw);
		const profile = await (await page.request.get('/api/admin/profile')).json();
		expect(profile.data.profile.stems.autoUpgrade).toBe(!was);
		await page.goto('/admin/profile');
		await expect(page.getByRole('switch', { name: t.admin.profile.upgrade.label })).toHaveAttribute(
			'aria-checked',
			String(!was)
		);
	});

	test('A-16-AT-06: the first stepper is in view at 320 × 640', async ({ world, browser }) => {
		const page = await admin(world, browser, { width: 320, height: 640 });
		await page.goto('/admin/rules');
		await expect(stepper(page, r.picking.label)).toBeInViewport();
	});

	test('A-16: only an admin reaches the page or its rules', async ({ world, browser }) => {
		const out = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		await out.goto('/admin/rules');
		await expect(out).toHaveURL(/\/admin\/sign-in\?next=/);
		expect((await out.request.put('/api/admin/rules', { data: { perSinger: 1 } })).status()).toBe(401);
	});
});

test.describe('ENCORE_MAX_PHONES=30', () => {
	test.use({ coreEnv: { ENCORE_MAX_PHONES: '30' } });

	test('A-16-AT-03: the phones row is read-only with the env text, and a PUT of maxPhones is 403', async ({
		world,
		browser
	}) => {
		const page = await admin(world, browser);
		await page.goto('/admin/rules');
		// DL-BLD-313: the env name is its own mono `code`.
		await expect(page.locator('code', { hasText: 'ENCORE_MAX_PHONES' })).toBeVisible();
		await expect(page.getByText('30', { exact: true })).toBeVisible();
		await expect(stepper(page, r.rooms.label)).toHaveCount(0);
		expect((await page.request.put('/api/admin/rules', { data: { maxPhones: 10 } })).status()).toBe(403);
	});
});

test.describe('ENCORE_MAX_PHONES=0', () => {
	test.use({ coreEnv: { ENCORE_MAX_PHONES: '0' } });

	test('A-16-AT-03: no limit set by the box reads so, with no "{here} of {cap}" sentence', async ({
		world,
		browser
	}) => {
		const page = await admin(world, browser);
		await page.goto('/admin/rules');
		await expect(page.getByText(r.rooms.envNoLimit)).toBeVisible();
		await expect(page.getByText(/ of \d+ in /)).toHaveCount(0);
	});
});
