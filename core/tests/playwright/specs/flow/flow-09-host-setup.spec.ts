// ENC-QA-014 (#2155): flow 09 · Setup, the box once and the party each night, step by step on its diagram
// (EncoreUI-Assets flows/09-host-setup.md), on an ENCORE_FIXTURES=1 build, on a 390 phone and a 1280 laptop.
// 09a is the Server admin's: the admin pages read their own `?state=` (the box's first run, a worker offline, a model
// missing, plain http), behind the real sign-in with the test core's admin key. 09b is any guest's: Room settings'
// Ready for tonight (H-03, H-04) from the fixture's first run, Start the party, the TV's attract, and Take host.
// "A real box" has no fixture state: A-10's 20 s worker test on a fake worker that fails or passes, TV connected?
// turning Ready when the TV opens, and the sound check's "did you hear it?" with the test sound on the TV (T-08).
import type { Page } from '@playwright/test';
import { test, expect, expectScreen, type FlowRoom } from '../../world/flow-room';
import { TEST_HOST_KEY } from '../../world/core';
import { startFakeWorker } from '../../world/workers';
import { toast } from '../../world/toast';
import { t as a } from '$lib/copy/en-admin';
import { en } from '$lib/copy/en';

const QUICK = { timeout: 5_000 };
const VIEWPORTS = { phone: { width: 390, height: 844 }, wide: { width: 1280, height: 800 } };

/** An admin browser of its own, signed in through the log's admin link (the key form is the first test's). */
async function signedInAdmin(
	browser: import('@playwright/test').Browser,
	baseURL: string,
	size: { width: number; height: number }
) {
	const page = await (await browser.newContext({ baseURL, viewport: size })).newPage();
	await page.goto(`/admin#k=${TEST_HOST_KEY}`);
	await expectScreen(page, 'A-06');
	return page;
}

/** Sam on Room settings, the TV at attract or the stage, at `size`. */
async function onRoom(room: FlowRoom, size: { width: number; height: number }) {
	const { guest, tv } = await room.open('theo', { guest: '/room', host: '/search', tv: '/tv' });
	await guest.page.setViewportSize(size);
	return { page: guest.page, tv: tv.page };
}

const checkRow = (page: Page, name: string) => page.locator('[data-region="checks"] li', { hasText: name });

for (const [vp, size] of Object.entries(VIEWPORTS)) {
	test.describe(vp, () => {
		test(`Flow 09a · a wrong key says so and A-05 says where the key is; the right one opens Admin home (${vp})`, async ({
			world,
			browser
		}) => {
			const page = await (await browser.newContext({ baseURL: world.baseURL, viewport: size })).newPage();
			await page.goto('/admin/sign-in');
			await expectScreen(page, 'A-04');
			// Sign in stays disabled until the page hydrates, so the key is typed once it can be sent.
			const signIn = page.getByRole('button', { name: 'Sign in' });
			await expect(signIn).toBeEnabled({ timeout: 15_000 });
			await page.getByLabel('Admin key').fill('not-the-key');
			await signIn.click();
			await expect(page.getByRole('alert')).toContainText("That's not the admin key.", QUICK);
			await page.getByRole('link', { name: "Where's my admin key?" }).click();
			await expectScreen(page, 'A-05');
			await expect(page.getByText('docker compose logs core | grep "Admin link"')).toBeVisible(QUICK);
			await page.goBack();
			await expectScreen(page, 'A-04');
			await page.getByLabel('Admin key').fill(TEST_HOST_KEY);
			await page.getByRole('button', { name: 'Sign in' }).click();
			await expectScreen(page, 'A-06');
		});

		test(`Flow 09a · the log's admin link signs in, and the key leaves the address (${vp})`, async ({
			world,
			browser
		}) => {
			const page = await (await browser.newContext({ baseURL: world.baseURL, viewport: size })).newPage();
			await page.goto(`/admin#k=${TEST_HOST_KEY}`);
			await expectScreen(page, 'A-06');
			expect(new URL(page.url()).hash).toBe('');
		});

		test(`Flow 09a · Admin home's first run: connect a worker, the models, test it, phones can reach it (${vp})`, async ({
			world,
			browser
		}) => {
			const page = await signedInAdmin(browser, world.baseURL, size);
			await page.goto('/admin?state=first');
			await expectScreen(page, 'A-06');
			const home = page.locator('[data-region="admin-page"]');
			await expect(home).toContainText('First run', QUICK);
			await expect(home).toContainText('1. Connect a worker', QUICK);
			await expect(home).toContainText('./dev.sh compose --stems up -d', QUICK);
			await expect(home).toContainText('2. Check the models', QUICK);
			await expect(home).toContainText('Defaults: Demucs, word-by-word timing, Whisper base', QUICK);
			await expect(home).toContainText('3. Test the worker', QUICK);
			await expect(home).toContainText('4. Check phones can reach the box', QUICK);
			// The models step opens A-09, where the defaults are.
			await page.getByRole('link', { name: 'Open Model profile' }).click();
			await expectScreen(page, 'A-09');
		});

		test(`Flow 09a · no worker connected, a model missing, plain http: each names its fix (${vp})`, async ({
			world,
			browser
		}) => {
			const page = await signedInAdmin(browser, world.baseURL, size);
			await page.goto('/admin?state=offline');
			await expectScreen(page, 'A-06');
			await expect(page.locator('[data-region="admin-page"]')).toContainText('Stage GPU is offline', QUICK);
			await page.goto('/admin/workers/kitchen-laptop?state=missing');
			await expectScreen(page, 'A-08');
			await expect(page.getByText('Model missing', { exact: true })).toBeVisible(QUICK);
			await expect(page.locator('[data-region="admin-page"]')).toContainText('Not on this worker.', QUICK);
			await page.goto('/admin/network?state=plainhttp');
			await expectScreen(page, 'A-14');
			await expect(page.getByText('Phones join over plain http')).toBeVisible(QUICK);
			await expect(page.getByText('Phones can reach the box')).toBeVisible(QUICK);
		});

		test(`Flow 09b · Ready for tonight: 2 to fix, each a box job that names who fixes it (${vp})`, async ({ room }) => {
			const { page } = await onRoom(room, size);
			await room.load('theo', 'first');
			await expectScreen(page, 'C-01');
			await expectScreen(page, 'H-04');
			await expect(page.locator('[data-region="next-step"]')).toContainText('2 to fix', QUICK);
			for (const name of ['Phones joining', 'Making new songs']) {
				await expect(checkRow(page, name)).toContainText('Not ready', QUICK);
				await expect(checkRow(page, name)).toContainText('Ask Ruth', QUICK);
			}
			// A soft one left: the party can start anyway.
			await room.load('theo', 'first-soft');
			await expect(page.locator('[data-region="next-step"]')).toContainText('1 to fix', QUICK);
			await expect(page.getByRole('button', { name: 'Start the party anyway' })).toBeVisible(QUICK);
			await expect(checkRow(page, 'Making new songs')).toContainText(en.room.check.make.not, QUICK);
		});

		test(`Flow 09b · every check Ready → Start the party → the TV shows the join QR and code (${vp})`, async ({
			room
		}) => {
			const { page, tv } = await onRoom(room, size);
			await room.load('theo', 'first-ready');
			await expectScreen(page, 'H-03');
			// Lean: no reason line; the next step is Start the party alone.
			await expect(page.locator('[data-region="next-step"]')).toHaveAttribute('data-step', 'ready', QUICK);
			// By id: "TV" is also in "Sound on the TV".
			for (const id of ['tv', 'sound', 'join', 'make'])
				await expect(page.locator(`[data-region="checks"] li[data-check="${id}"]`)).toContainText('Ready', QUICK);
			const start = page.waitForRequest((r) => r.url().endsWith('/api/room/start') && r.method() === 'POST');
			await page.getByRole('button', { name: 'Start the party', exact: true }).click();
			await start;
			// The real room starts; the fixture's attract is the state it leads to.
			await room.load('theo', 'T-01');
			await expectScreen(tv, 'T-01');
			await expect(tv.locator('[data-screen="T-01"]')).toContainText('Scan to sing', QUICK);
			await expect(tv.locator('[data-screen="T-01"]')).toContainText('PINE 42', QUICK);
		});

		test(`Flow 09b · no host by default; Take host? says it locks nothing yet (${vp})`, async ({ room }) => {
			const { page } = await onRoom(room, size);
			await room.load('theo');
			await expect(page.getByText(en.room.hostCard.noneTitle, { exact: true })).toBeVisible(QUICK);
			// The sheet opens from the page's own `?state=` on load; the room is unchanged.
			await page.goto('/room?at=theo&state=take-host');
			await expectScreen(page, 'C-22');
			await expect(page.locator('[data-region="take-host"]')).toContainText(
				'Locks lift if your phone is quiet for 5 min.',
				QUICK
			);
		});
	});
}

test.describe('a real box', () => {
	test.use({ startParty: false });
	const at = a.admin.test;
	const check = (page: Page, id: string) => page.locator(`[data-region="checks"] [data-check="${id}"]`);

	/** Test this worker (A-10) on `workerId`'s page, started. */
	async function testWorker(page: Page, workerId: string) {
		await page.goto(`/admin/workers/${workerId}`);
		await page.getByRole('link', { name: a.admin.worker.test }).click();
		await expectScreen(page, 'A-10');
		const sheet = page.getByRole('dialog', { name: at.title(workerId) });
		await sheet.getByRole('button', { name: at.start }).click();
		return sheet;
	}

	test('Flow 09a · Test this worker (A-10) fails at Split the voice: the worker’s error line, and Change the model', async ({
		world,
		browser
	}) => {
		const up = await startFakeWorker(world, { workerId: 'flow09-fail', fail: 'stems' });
		try {
			const sheet = await testWorker(await signedInAdmin(browser, world.baseURL, VIEWPORTS.phone), 'flow09-fail');
			await expect(sheet.getByText(at.failedAt(at.step.stems))).toBeVisible();
			await expect(sheet.locator('code')).toContainText('injected failure for stems');
			await expect(sheet.getByRole('button', { name: at.changeModel })).toBeVisible();
		} finally {
			await up.stop();
		}
	});

	test('Flow 09a · Test this worker (A-10) passes: Passed, ready to make songs', async ({ world, browser }) => {
		const up = await startFakeWorker(world, { workerId: 'flow09-pass' });
		try {
			const sheet = await testWorker(await signedInAdmin(browser, world.baseURL, VIEWPORTS.phone), 'flow09-pass');
			await expect(sheet.getByText(at.passed, { exact: true })).toBeVisible();
			await sheet.getByRole('button', { name: at.done }).click();
			await expect(sheet).toBeHidden();
		} finally {
			await up.stop();
		}
	});

	test('Flow 09b · TV connected? no: Pair the TV with the address; opening /tv makes it Ready', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await sam.goto('/room');
		await expectScreen(sam, 'H-04');
		await expect(check(sam, 'tv')).toHaveAttribute('data-look', 'not-ready');
		await expect(check(sam, 'tv').getByRole('button', { name: en.room.check.tv.fix })).toBeVisible();
		await world.openTv();
		await expect(check(sam, 'tv')).toHaveAttribute('data-look', 'ready', { timeout: 20_000 });
	});

	test('Flow 09b · sound check: Play the test sound puts it on the TV (T-08); Yes, I heard it makes it Ready', async ({
		world
	}) => {
		const tv = await world.openTv();
		const sam = await world.openPhone('Sam');
		await sam.goto('/room');
		const sound = check(sam, 'sound');
		// #5279: nothing played yet, so nothing to ask about.
		await expect(sound).not.toContainText(en.room.check.sound.not);
		await sound.getByRole('button', { name: en.room.check.sound.first }).click();
		await expectScreen(tv, 'T-08');
		await sound.getByRole('button', { name: en.room.check.heard }).click();
		await expect(sound).toHaveAttribute('data-look', 'ready');
		await expect(toast(sam).getByText(en.toast.check.ready(en.room.check.sound.name))).toBeVisible();
	});
});
