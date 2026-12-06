// Flow 09 (EncoreUI-Assets flows/09-host-setup.md, #2155): 09a the Server admin's first run of the box, then 09b the
// party's readiness, which any guest does. One named test per diagram step, on a real core (the box's own checks and
// workers), with a fixture state only where the box can't be made to say it: a worker without its model (A-08).
// Not here: "Everything is ready" on Admin home (the test box serves plain http, so Phones join over plain http stays
// in Needs you); "Enough ready songs?" (H-04 has no song-count check yet); Skip for tonight (H-04's own probe).
import type { Browser, Page } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { TEST_HOST_KEY } from '../../world/core';
import { startFakeWorker } from '../../world/workers';
import { t as a } from '$lib/copy/en-admin';
import { en } from '$lib/copy/en';
import { t as tvEn } from '$lib/copy/en-tv';

const h = a.admin.home;
const PHONE = { width: 390, height: 844 };
const WIDE = { width: 1280, height: 800 };

/** A fresh browser on the box, signed out: the admin's laptop or phone before the link. */
async function browserOn(world: World, browser: Browser, viewport = PHONE): Promise<Page> {
	const context = await browser.newContext({ baseURL: world.baseURL, viewport });
	return context.newPage();
}

async function signedIn(world: World, browser: Browser, viewport = PHONE): Promise<Page> {
	const page = await browserOn(world, browser, viewport);
	await world.becomeHost(page);
	return page;
}

const needs = (page: Page) => page.locator('section[aria-labelledby="a06-needs"]');
const firstCard = (page: Page) => page.locator('section[aria-labelledby="a06-first"]');

test.describe('09a · Box setup (Server admin, once)', () => {
	test.use({ startParty: false });

	test('Opens the Admin link from the log: the key leaves the address, signed in, Admin home (A-06)', async ({
		world,
		browser
	}) => {
		const page = await browserOn(world, browser);
		await page.goto(`/admin#k=${TEST_HOST_KEY}`);
		await page.waitForURL((u) => u.pathname === '/admin');
		await expectScreen(page, 'A-06');
		expect(await page.evaluate(() => location.href)).not.toContain('k=');
	});

	test('Pastes a wrong key on Admin sign-in (A-04): That’s not the admin key; Where’s my admin key? (A-05) has the log command', async ({
		world,
		browser
	}) => {
		const page = await browserOn(world, browser);
		await page.goto('/admin');
		await expectScreen(page, 'A-04');
		await page.getByLabel(a.admin.signIn.keyLabel).fill('not-the-key');
		await page.getByRole('button', { name: a.admin.signIn.submit }).click();
		await expect(page.getByRole('alert')).toHaveText(a.admin.signIn.wrongKey);
		await page.getByRole('link', { name: a.admin.signIn.help }).click();
		await expectScreen(page, 'A-05');
		await expect(page.getByText(a.admin.keyHelp.s1.cmd)).toBeVisible();
		// Right key: back through A-04 to Admin home.
		await page.goto('/admin/sign-in');
		await page.getByLabel(a.admin.signIn.keyLabel).fill(TEST_HOST_KEY);
		await page.getByRole('button', { name: a.admin.signIn.submit }).click();
		await expectScreen(page, 'A-06');
	});

	test('Admin home (A-06), no worker connected: the first-run card’s four steps, and docker compose up -d worker', async ({
		world,
		browser
	}) => {
		const page = await signedIn(world, browser);
		await page.goto('/admin');
		await expectScreen(page, 'A-06');
		const card = firstCard(page);
		await expect(card).toContainText(h.first.tag(0));
		for (const s of [h.first.s1, h.first.s2, h.first.s3, h.first.s4]) await expect(card).toContainText(s.title);
		await expect(card).toContainText(a.admin.workers.empty.cmd);
		await expect(needs(page).locator('li').filter({ hasText: h.needs.noWorker.title })).toBeVisible();
	});

	test('A worker connects: No worker connected goes, and Model profile (A-09) holds the defaults', async ({
		world,
		browser
	}) => {
		const up = await startFakeWorker(world, { workerId: 'flow09-gpu' });
		try {
			const page = await signedIn(world, browser);
			await page.goto('/admin');
			await expectScreen(page, 'A-06');
			// The first-run card is for a box with no worker at all.
			await expect(firstCard(page)).toHaveCount(0);
			await expect(needs(page).locator('li').filter({ hasText: h.needs.noWorker.title })).toHaveCount(0);
			await page.goto('/admin/profile');
			await expectScreen(page, 'A-09');
		} finally {
			await up.stop();
		}
	});

	test('A worker without its model: Worker detail (A-08) says it isn’t on this worker, with the badge', async ({
		world,
		browser
	}) => {
		const page = await signedIn(world, browser);
		await page.goto('/admin/workers/kitchen-laptop?state=missing');
		await expectScreen(page, 'A-08');
		const stems = page.getByRole('button', { name: new RegExp(`^${a.admin.jobs.stemModel.label}`) });
		await expect(stems).toContainText(a.admin.jobs.missing);
		await expect(stems).toContainText(a.admin.workers.badge.missing);
	});

	test('Test this worker (A-10) fails at Split the voice: the worker’s error line, and Change the model', async ({
		world,
		browser
	}) => {
		const up = await startFakeWorker(world, { workerId: 'flow09-fail', fail: 'stems' });
		try {
			const page = await signedIn(world, browser);
			await page.goto('/admin/workers/flow09-fail');
			await page.getByRole('link', { name: a.admin.worker.test }).click();
			await expectScreen(page, 'A-10');
			const sheet = page.getByRole('dialog', { name: a.admin.test.title('flow09-fail') });
			await sheet.getByRole('button', { name: a.admin.test.start }).click();
			await expect(sheet.getByText(a.admin.test.failedAt(a.admin.test.step.stems))).toBeVisible();
			await expect(sheet.locator('code')).toContainText('injected failure for stems');
			await expect(sheet.getByRole('button', { name: a.admin.test.changeModel })).toBeVisible();
		} finally {
			await up.stop();
		}
	});

	test('Test this worker (A-10) passes: Passed, ready to make songs', async ({ world, browser }) => {
		const up = await startFakeWorker(world, { workerId: 'flow09-pass' });
		try {
			const page = await signedIn(world, browser);
			await page.goto('/admin/workers/flow09-pass');
			await page.getByRole('link', { name: a.admin.worker.test }).click();
			const sheet = page.getByRole('dialog', { name: a.admin.test.title('flow09-pass') });
			await sheet.getByRole('button', { name: a.admin.test.start }).click();
			await expect(sheet.getByText(a.admin.test.passed('flow09-pass'))).toBeVisible();
			await sheet.getByRole('button', { name: a.admin.test.done }).click();
			await expect(sheet).toBeHidden();
		} finally {
			await up.stop();
		}
	});

	test('Phones can reach the address? (A-14): plain http says what breaks, and the fix', async ({ world, browser }) => {
		const page = await signedIn(world, browser);
		await page.goto('/admin/network');
		await expectScreen(page, 'A-14');
		await expect(page.getByText(a.admin.network.https.http, { exact: true })).toBeVisible();
		await expect(page.getByText(a.admin.network.https.httpLine)).toBeVisible();
	});
});

const CHECKS = '[data-region="checks"]';
const NEXT = '[data-region="next-step"]';
const check = (page: Page, id: string) => page.locator(`${CHECKS} [data-check="${id}"]`);

for (const [size, viewport] of [
	['phone', PHONE],
	['wide', WIDE]
] as const)
	test.describe(`09b · Party setup (anyone, each night), ${size}`, () => {
		test.use({ startParty: false });

		/** Sam's phone on Room settings, at this viewport. */
		async function samOnRoom(world: World): Promise<Page> {
			const sam = await world.openPhone('Sam');
			await sam.setViewportSize(viewport);
			await sam.goto('/room');
			await expectScreen(sam, 'H-04');
			return sam;
		}

		test('Ready for tonight (H-04), TV connected? no: Pair the TV with the address; opening /tv makes it Ready', async ({
			world
		}) => {
			const sam = await samOnRoom(world);
			await expect(check(sam, 'tv')).toHaveAttribute('data-look', 'not-ready');
			await expect(check(sam, 'tv')).toContainText(en.room.check.tv.name);
			await expect(check(sam, 'tv').getByRole('button', { name: en.room.check.tv.fix })).toBeVisible();
			await world.openTv();
			await expect(check(sam, 'tv')).toHaveAttribute('data-look', 'ready', { timeout: 20_000 });
		});

		test('Sound check: Play it again puts the test sound on the TV (T-08); Yes, I heard it makes it Ready', async ({
			world
		}) => {
			const tv = await world.openTv();
			const sam = await samOnRoom(world);
			const sound = check(sam, 'sound');
			await expect(sound).toContainText(en.room.check.sound.not);
			await sound.getByRole('button', { name: en.room.check.sound.fix }).click();
			await expectScreen(tv, 'T-08');
			await sound.getByRole('button', { name: en.room.check.heard }).click();
			await expect(sound).toHaveAttribute('data-look', 'ready');
			// A Ready row keeps its name only; the toast says it.
			await expect(sam.getByText(en.toast.check.ready(en.room.check.sound.name))).toBeVisible();
		});

		test('Songs can be made? no: Not ready, Ready songs still play, and it’s the box’s job', async ({ world }) => {
			const sam = await samOnRoom(world);
			await expect(check(sam, 'make')).not.toHaveAttribute('data-look', 'ready');
			await expect(check(sam, 'make')).toContainText(en.room.check.make.not);
		});

		test('All set, or set with notes: Start the party; the TV switches to attract (T-01), the QR and room code', async ({
			world
		}) => {
			const tv = await world.openTv();
			const sam = await samOnRoom(world);
			await world.becomeHost(sam);
			const set = await sam.request.put('/api/admin/network', { data: { joinOrigin: 'http://192.168.1.20:3000' } });
			expect(set.ok()).toBe(true);
			for (const id of ['join', 'tv']) await sam.request.post(`/api/room/checks/${id}/recheck`);
			await sam.goto('/room');
			await expect(sam.locator(NEXT)).toHaveAttribute('data-step', 'soft', { timeout: 20_000 });
			// Before the party the TV is already on attract; Start takes it to the lobby, with the same QR and code.
			await expectScreen(tv, 'T-01');
			await sam.getByRole('button', { name: en.room.next.startAnyway }).click();
			await expect(sam).toHaveURL(/:\d+\/$/);
			await expectScreen(tv, 'T-02');
			await expect(tv.locator(`[aria-label*="${tvEn.tv.code(world.code)}"]`).first()).toBeVisible();
		});

		test('Take host? optional: Take host (C-22) locks nothing yet', async ({ world }) => {
			const sam = await samOnRoom(world);
			await sam.locator('[data-region="host-card"]').getByRole('button', { name: en.room.hostCard.take }).click();
			await expectScreen(sam, 'C-22');
			await expect(sam.getByText(en.host.take.body)).toBeVisible();
			await sam.locator('[data-region="take-host-actions"]').getByRole('button', { name: en.host.take.yes }).click();
			await expect(sam.getByText(en.toast.host.took)).toBeVisible();
		});
	});
