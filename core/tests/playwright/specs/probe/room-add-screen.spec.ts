// ENC-ROOM-409 (C-09), ENC-NGSET-005 (AT-SET-17): Add a screen in its own row on C-08, on a real build, previewed
// (DL-BLD-58), in a real room with a real TV: today's invite (code, link, Copy), waiting until a screen joins as a row.
// No sheet, no page: the old `/room/screens/add` lands on Screens (ENC-NGSET-090, AT-SET-35), and People's Show the
// join code opens it here. ADD_SHOTS=<dir> writes the frames.
import type { Browser, Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { en } from '$lib/copy/en';

const a = en.room.addScreen;
const ADD = '[data-region="screen-add"]';
const addRow = (p: Page) => p.locator('[data-screen="C-08"]').getByRole('button', { name: a.title });

async function openScreen(browser: Browser, world: World, real = false): Promise<Page> {
	const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, baseURL: world.baseURL });
	if (real) await ctx.addCookies([world.tvCookie]);
	const page = await ctx.newPage();
	await page.goto(`/tv?room=${encodeURIComponent(world.code)}`);
	return page;
}
async function openScreens(p: Page): Promise<void> {
	await p.goto('/room/screens');
	await expect(p.getByRole('heading', { level: 1, name: 'Screens' })).toBeVisible();
}
/** A tap before hydration opens nothing, so it is retried until the row opens. */
async function openAdd(p: Page): Promise<void> {
	await expect(async () => {
		await addRow(p).click();
		await expect(p.locator(ADD)).toBeVisible({ timeout: 1_000 });
	}).toPass({ timeout: 15_000 });
}

test.describe('previewed', () => {
	test('AT-SET-17: Add a screen opens in its row with the invite, no sheet and no entry; tapping it again closes it', async ({
		browser,
		world
	}) => {
		await openScreen(browser, world, true);
		const sam = await world.openPhone('Sam');
		await sam.goto('/room');
		await openScreens(sam);
		await openAdd(sam);
		await expect(sam).toHaveURL(/\/room\/screens$/);
		await expect(addRow(sam)).toHaveAttribute('aria-expanded', 'true');
		await expect(sam.locator('[role="dialog"]')).toHaveCount(0);
		const qr = sam.locator(`${ADD} [data-region="qr"]`);
		await expect(qr).toContainText(a.caption, { timeout: 10_000 });
		await expect(qr).toContainText(a.waiting);
		await expect(qr.getByRole('button', { name: /copy/i })).toBeVisible();
		// One open at a time: a screen's row closes Add, and Add closes it.
		await sam.locator('[data-screen-id] > button').first().click();
		await expect(sam.locator(ADD)).toHaveCount(0);
		await openAdd(sam);
		await expect(sam.locator('[data-region="screen-open"]')).toHaveCount(0);
		await addRow(sam).click();
		await expect(sam.locator(ADD)).toHaveCount(0);
		// No entry of its own: Back leaves Screens.
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room$/);
	});

	test("AT-SET-35: the old pages' URLs land on Screens, query kept; People's Show the join code opens Add in its row", async ({
		browser,
		world
	}) => {
		await openScreen(browser, world, true);
		const sam = await world.openPhone('Sam');
		for (const old of ['/room/screens/add', '/room/screens/tv-1']) {
			const res = await sam.request.get(`${old}?at=x`, { maxRedirects: 0 });
			expect(res.status()).toBe(308);
			expect(res.headers()['location']).toBe('/room/screens?at=x');
		}
		await sam.goto('/room/screens/add');
		await expect(sam).toHaveURL(/\/room\/screens$/);
		await expect(sam.locator('[data-screen="C-08"]')).toBeVisible();
		await expect(sam.locator(ADD)).toHaveCount(0);

		// From People: Screens pushed with Add open; the room's TV, in the snapshot after it opens, is no new screen.
		await sam.goto('/room/people');
		// A tap before hydration opens nothing, so it taps again only while People is still up.
		await expect(async () => {
			if (/\/room\/people$/.test(sam.url())) await sam.getByRole('button', { name: en.room.people.showCode }).click();
			await expect(sam.locator(ADD)).toBeVisible({ timeout: 1_000 });
		}).toPass({ timeout: 15_000 });
		await expect(sam).toHaveURL(/\/room\/screens$/);
		await expect(sam.locator(`${ADD} [data-region="qr"]`)).toContainText(a.caption, { timeout: 10_000 });
		await expect(sam.locator(ADD)).not.toContainText('Added');
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room\/people$/);
	});

	test('AT-SET-17 at 390: opened, the invite scrolls into view, its foot clear of the Now bar', async ({
		browser,
		world
	}) => {
		await openScreen(browser, world, true);
		const sam = await world.openPhone('Sam');
		await sam.setViewportSize({ width: 390, height: 844 });
		await openScreens(sam);
		const bar = sam.locator('[data-region="nowbar"]');
		await expect(bar).toBeVisible();
		await openAdd(sam);
		await expect(sam.locator(`${ADD} [data-region="qr"]`)).toContainText(a.waiting, { timeout: 10_000 });
		await expect
			.poll(async () => {
				const foot = (await sam.locator(ADD).boundingBox())!;
				const top = (await bar.boundingBox())!.y;
				return foot.y + foot.height <= top + 1;
			})
			.toBe(true);
	});

	test('AT-SET-17, C-09-AT-06: a screen joins while it is open: the plate says so and the screen is a row', async ({
		browser,
		world
	}) => {
		await openScreen(browser, world, true);
		const sam = await world.openPhone('Sam');
		await openScreens(sam);
		await openAdd(sam);
		await expect(sam.locator(`${ADD} [data-region="qr"]`)).toContainText(a.caption, { timeout: 10_000 });
		await openScreen(browser, world);
		await expect(sam.locator(ADD)).toContainText('Added', { timeout: 15_000 });
		await expect(sam.locator('[data-screen="C-08"] [data-screen-id]')).toHaveCount(2);
		await addRow(sam).click();
		await expect(sam.locator(ADD)).toHaveCount(0);
	});

	// People's Show the join code only shows to someone alone, and a locked guest never is (the host is here), so the
	// row is the locked path; People's own check is the same `openLocked('screens')`.
	test('C-09-AT-08, AT-SET-23: with screens locked, Add a screen toasts, never the invite', async ({
		browser,
		world
	}) => {
		await openScreen(browser, world, true);
		const alex = await world.openPhone('Alex');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: ['screens'], all: false } })).ok()).toBe(
			true
		);
		const sam = await world.openPhone('Sam');
		const locked = sam.locator('[data-sonner-toast]').filter({ hasText: 'Alex locked this' });
		await openScreens(sam);
		await expect(async () => {
			if (!(await locked.isVisible())) await addRow(sam).click();
			await expect(locked).toBeVisible({ timeout: 1_000 });
		}).toPass({ timeout: 15_000 });
		await expect(sam.getByRole('dialog')).toHaveCount(0);
		await expect(sam.locator(ADD)).toHaveCount(0);
		expect((await sam.request.post('/api/room/screens/invite', { data: {} })).status()).toBe(403);
	});

	test('#5021: a refetch at expiry that fails shows Try again and posts nothing more until it is tapped', async ({
		browser,
		world
	}) => {
		await openScreen(browser, world, true);
		const sam = await world.openPhone('Sam');
		let posts = 0;
		// The first code expires in a second; every fetch after it fails.
		await sam.route('**/api/room/screens/invite', async (route) => {
			if (++posts > 1) return route.fulfill({ status: 500, json: { ok: false, code: 'internal', retryable: true } });
			const res = await route.fetch();
			const body = (await res.json()) as { ok: true; data: { expiresAt: string } };
			body.data.expiresAt = new Date(Date.now() + 1_000).toISOString();
			await route.fulfill({ response: res, json: body });
		});
		await openScreens(sam);
		await openAdd(sam);
		const retry = sam.locator(ADD).getByRole('button', { name: en.state.tryAgain });
		await expect(retry).toBeVisible({ timeout: 10_000 });
		await sam.waitForTimeout(1_500);
		expect(posts).toBe(2);
		await retry.click();
		await expect.poll(() => posts).toBe(3);
	});

	test('frames: Add a screen open in its row', async ({ browser, world }) => {
		const dir = process.env.ADD_SHOTS;
		test.skip(!dir, 'ADD_SHOTS unset');
		await openScreen(browser, world, true);
		const sam = await world.openPhone('Sam');
		for (const [width, height] of [
			[390, 844],
			[320, 640],
			[1280, 800]
		] as const) {
			await sam.setViewportSize({ width, height });
			await openScreens(sam);
			await openAdd(sam);
			await expect(sam.locator(`${ADD} [data-region="qr"]`)).toContainText(a.caption, { timeout: 10_000 });
			await sam.waitForTimeout(500);
			await sam.screenshot({ path: `${dir}/c09-row-${width}.png`, fullPage: true });
		}
	});
});
