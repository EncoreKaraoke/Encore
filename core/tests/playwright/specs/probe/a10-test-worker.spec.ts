// A-10 Test this worker (#2086), the sheet over A-08, on a real build, with fake workers on a
// real core: a pass, a failed step, only the jobs that are on, a cold load of `?test`, a close mid-run, the button in
// view at 320 × 640 at 130 %, and who may start or read a test.
// shortcut: AT-6 (the library and the line unchanged) is pinned by admin-worker-test.test.ts; AT-8 parity runs in the
// parity project.
import type { Browser, Page } from '@playwright/test';
import { join } from 'node:path';
import { test, expect, type World } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { setBigText } from '../../../parity/quality';
import { t } from '$lib/copy/en-admin';

const x = t.admin.test;
const w = t.admin.worker;
const SHOTS = process.env.ADMIN_SHOTS;
const PHONE = { width: 390, height: 844 };

async function admin(world: World, browser: Browser, viewport = PHONE): Promise<Page> {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport });
	const page = await context.newPage();
	await world.becomeHost(page);
	return page;
}
const sheet = (page: Page, name: string) => page.getByRole('dialog', { name: x.title(name) });
async function openTest(page: Page, id: string) {
	await page.goto(`/admin/workers/${id}`);
	await page.getByRole('link', { name: w.test }).click();
	await expect(sheet(page, id)).toBeVisible();
}

test('A-10-AT-01: Start runs every step in order with its time, says it passed, and Done goes back to the button', async ({
	world,
	browser
}) => {
	const up = await startFakeWorker(world, { workerId: 'a10-pass' });
	try {
		const page = await admin(world, browser);
		await openTest(page, 'a10-pass');
		const s = sheet(page, 'a10-pass');
		await expect(s.getByText(x.waiting)).toHaveCount(3);
		await s.getByRole('button', { name: x.start }).click();
		await expect(s.getByText(x.passed, { exact: true })).toBeVisible();
		await expect(s.getByRole('listitem')).toHaveText([
			new RegExp(`${x.step.fetch}.*Pass\\s· `),
			new RegExp(`${x.step.stems}.*Pass\\s· `),
			new RegExp(`${x.step.align}.*Pass\\s· `)
		]);
		if (SHOTS) await page.screenshot({ path: join(SHOTS, 'a10-passed-p390.png') });
		await s.getByRole('button', { name: x.done }).click();
		await expect(s).toBeHidden();
		await expect(page).not.toHaveURL(/\?test/);
		await expect(page.getByRole('link', { name: w.test })).toBeFocused();
		// #4868: Done was Back, so `?test` is the entry ahead, not a second A-08 under this one.
		await page.goForward();
		await expect(page).toHaveURL(/\?test$/);
	} finally {
		await up.stop();
	}
});

test('A-10-AT-02: a failed step says Fail with its error, the result names it, and Change the model goes to the row', async ({
	world,
	browser
}) => {
	const up = await startFakeWorker(world, { workerId: 'a10-fail', fail: 'stems' });
	try {
		const page = await admin(world, browser);
		await openTest(page, 'a10-fail');
		const s = sheet(page, 'a10-fail');
		await s.getByRole('button', { name: x.start }).click();
		await expect(s.getByText(x.failedAt(x.step.stems))).toBeVisible();
		const failed = s.getByRole('listitem').filter({ hasText: x.step.stems });
		await expect(failed).toContainText(x.fail);
		await expect(failed.locator('code')).toContainText('injected failure for stems');
		if (SHOTS) await page.screenshot({ path: join(SHOTS, 'a10-failed-p390.png') });
		await expect(s.getByRole('button', { name: x.again })).toBeVisible();
		await s.getByRole('button', { name: x.changeModel }).click();
		await expect(s).toBeHidden();
		await expect(page.getByRole('button', { name: new RegExp(`^${t.admin.jobs.stemModel.label}`) })).toBeFocused();
	} finally {
		await up.stop();
	}
});

test('A-10-AT-03: only the jobs the worker does are listed', async ({ world, browser }) => {
	const up = await startFakeWorker(world, { workerId: 'a10-align', capabilities: ['align'] });
	try {
		const page = await admin(world, browser);
		await openTest(page, 'a10-align');
		await expect(sheet(page, 'a10-align').getByRole('listitem')).toHaveText([new RegExp(x.step.align)]);
	} finally {
		await up.stop();
	}
});

test('A-10-AT-04: a cold load of ?test opens the sheet over A-08, and Back closes it and stays', async ({
	world,
	browser
}) => {
	const up = await startFakeWorker(world, { workerId: 'a10-cold' });
	try {
		const page = await admin(world, browser);
		await page.goto('/admin/workers/a10-cold');
		await page.goto('/admin/workers/a10-cold?test');
		await expect(sheet(page, 'a10-cold')).toBeVisible();
		await expect(page.getByRole('heading', { level: 1, name: 'a10-cold' })).toBeAttached();
		await page.goBack();
		await expect(sheet(page, 'a10-cold')).toBeHidden();
		await expect(page).toHaveURL(/\/admin\/workers\/a10-cold$/);
	} finally {
		await up.stop();
	}
});

test('A-10-AT-05: closed mid-run, the test goes on; reopened, the sheet carries on to the result', async ({
	world,
	browser
}) => {
	const up = await startFakeWorker(world, { workerId: 'a10-slow', slowMsFor: { stems: 4000 } });
	try {
		const page = await admin(world, browser);
		await openTest(page, 'a10-slow');
		const s = sheet(page, 'a10-slow');
		const chip = page.locator('header').getByText(x.testing, { exact: true });
		await s.getByRole('button', { name: x.start }).click();
		await expect(s.getByText(x.running)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(s).toBeHidden();
		// #4860: A-08 says the test runs on beside the status, and reopening mid-run shows its live state.
		await expect(chip).toBeVisible();
		if (SHOTS) await page.screenshot({ path: join(SHOTS, 'a08-testing-p390.png') });
		await page.getByRole('link', { name: w.test }).click();
		await expect(s.getByRole('listitem').filter({ hasText: x.step.fetch })).toContainText(/Pass/);
		await page.keyboard.press('Escape');
		await expect(s).toBeHidden();
		// It ends with the sheet closed: the chip goes, and reopening shows the result, not a frozen Testing….
		await expect(chip).toBeHidden({ timeout: 15_000 });
		await page.getByRole('link', { name: w.test }).click();
		await expect(s.getByText(x.passed, { exact: true })).toBeVisible();
	} finally {
		await up.stop();
	}
});

test('A-10 #4894.5: reads that fail mid-run keep the test, and it carries on to the result', async ({
	world,
	browser
}) => {
	const up = await startFakeWorker(world, { workerId: 'a10-drop', slowMsFor: { stems: 3000 } });
	try {
		const page = await admin(world, browser);
		await openTest(page, 'a10-drop');
		const s = sheet(page, 'a10-drop');
		await s.getByRole('button', { name: x.start }).click();
		await expect(s.getByText(x.running)).toBeVisible();
		// About a second of dropped reads, as a network blip.
		let dropped = 0;
		await page.route(/\/api\/admin\/workers\/a10-drop\/test\/./, (r) => (dropped++ < 2 ? r.abort() : r.continue()));
		await expect.poll(() => dropped, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
		// On main the first failed read sent the sheet back to Start the test.
		await expect(s.getByRole('button', { name: x.start })).toHaveCount(0);
		await expect(s.getByText(x.passed, { exact: true })).toBeVisible({ timeout: 15_000 });
	} finally {
		await up.stop();
	}
});

test('A-10-AT-02 #4860: from 60em, Change the model focuses the Stem model select', async ({ world, browser }) => {
	const up = await startFakeWorker(world, { workerId: 'a10-wide', fail: 'stems' });
	try {
		const page = await admin(world, browser, { width: 1280, height: 800 });
		await openTest(page, 'a10-wide');
		const s = sheet(page, 'a10-wide');
		await s.getByRole('button', { name: x.start }).click();
		await expect(s.getByText(x.failedAt(x.step.stems))).toBeVisible();
		await s.getByRole('button', { name: x.changeModel }).click();
		await expect(s).toBeHidden();
		await expect(page.getByRole('combobox', { name: new RegExp(`^${t.admin.jobs.stemModel.label}`) })).toBeFocused();
	} finally {
		await up.stop();
	}
});

test('A-10-AT-07: at 320 × 640 at 130 % Start the test is in view without scrolling', async ({ world, browser }) => {
	const up = await startFakeWorker(world, { workerId: 'a10-small' });
	try {
		const page = await admin(world, browser, { width: 320, height: 640 });
		await openTest(page, 'a10-small');
		await setBigText(page, true);
		expect(await page.evaluate(() => document.documentElement.style.fontSize)).toBe('130%');
		await expect(sheet(page, 'a10-small').getByRole('button', { name: x.start })).toBeInViewport();
	} finally {
		await up.stop();
	}
});

test('A-10: a busy worker refuses a second test, and only an admin starts or reads one, on its own worker', async ({
	world,
	browser
}) => {
	const a = await startFakeWorker(world, { workerId: 'a10-a', slowMsFor: { fetch: 1500 } });
	const b = await startFakeWorker(world, { workerId: 'a10-b' });
	try {
		const page = await admin(world, browser);
		const started = await page.request.post('/api/admin/workers/a10-a/test');
		expect(started.status()).toBe(200);
		const { testId } = (await started.json()).data as { testId: string };
		// A second start while it runs is refused, and the sheet says so.
		await openTest(page, 'a10-a');
		await sheet(page, 'a10-a').getByRole('button', { name: x.start }).click();
		await expect(sheet(page, 'a10-a').getByText(x.cantStart.busy('a10-a'))).toBeVisible();
		// #5284: the sheet follows the running one to its result (A-10 §11).
		await expect(sheet(page, 'a10-a').getByText(x.passed)).toBeVisible({ timeout: 15_000 });
		// A test id reads only through the worker it ran on.
		expect((await page.request.get(`/api/admin/workers/a10-a/test/${testId}`)).status()).toBe(200);
		expect((await page.request.get(`/api/admin/workers/a10-b/test/${testId}`)).status()).toBe(404);

		const out = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		expect((await out.request.post('/api/admin/workers/a10-b/test')).status()).toBe(401);
		expect((await out.request.get(`/api/admin/workers/a10-a/test/${testId}`)).status()).toBe(401);
		const guest = await world.openPhone('Ana');
		expect((await guest.request.post('/api/admin/workers/a10-b/test')).status()).toBe(403);
		expect((await guest.request.get(`/api/admin/workers/a10-a/test/${testId}`)).status()).toBe(403);
	} finally {
		await a.stop();
		await b.stop();
	}
});
