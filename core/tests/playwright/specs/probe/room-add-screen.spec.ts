// ENC-ROOM-409 (C-09): Add a screen over C-08 on a real build, previewed (DL-BLD-58), in a real room with a real TV.
// The sheet's own states are tests/component/c09.spec.ts. shortcut: AT-04's parity pair waits for the parity
// project's phone harness (it skips every `(client)` pair); ADD_SHOTS=<dir> writes the frames it is compared from.
import type { Browser, Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { en } from '$lib/copy/en';

const a = en.room.addScreen;
const SHEET = '[data-screen="C-09"]';
const addButton = (p: Page) => p.locator('[data-screen="C-08"]').getByRole('button', { name: 'Add a screen' });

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
/** A tap before hydration opens nothing, so it is retried until the sheet shows. */
async function openAdd(p: Page): Promise<void> {
	await expect(async () => {
		await addButton(p).click();
		await expect(p.locator(SHEET)).toBeVisible({ timeout: 1_000 });
	}).toPass({ timeout: 15_000 });
}

test.describe('previewed', () => {
	test('C-09-AT-03: Add a screen opens /room/screens/add; Back closes it, Forward reopens it; a cold load opens it in place', async ({
		browser,
		world
	}) => {
		await openScreen(browser, world, true);
		const sam = await world.openPhone('Sam');
		await openScreens(sam);
		await openAdd(sam);
		await expect(sam).toHaveURL(/\/room\/screens\/add$/);
		await expect(sam.locator(SHEET).getByRole('heading', { name: a.title })).toBeFocused();
		await expect(sam.locator(`${SHEET} [data-region="qr"]`)).toContainText(a.caption, { timeout: 10_000 });
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room\/screens$/);
		await expect(sam.locator(SHEET)).toBeHidden();
		await sam.goForward();
		await expect(sam).toHaveURL(/\/room\/screens\/add$/);
		await expect(sam.locator(SHEET)).toBeVisible();
		await sam.locator(SHEET).getByRole('button', { name: a.done }).click();
		await expect(sam).toHaveURL(/\/room\/screens$/);
		await expect(sam.locator(SHEET)).toBeHidden();

		// Cold: Screens under the sheet, on the load's own entry; Done leaves Screens there, not Discover, and Back then
		// goes to the page before the load, never back into the sheet.
		await sam.goto('/room');
		await sam.goto('/room/screens/add');
		await expect(sam.locator(SHEET)).toBeVisible();
		await expect(sam.locator('[data-screen="C-08"]')).toBeAttached();
		// The room's TV, in the snapshot that lands after the sheet opens, is no new screen.
		await expect(sam.locator(`${SHEET} [data-region="qr"]`)).toContainText(a.caption, { timeout: 10_000 });
		await expect(sam.locator(SHEET)).not.toContainText('Added');
		await sam.locator(SHEET).getByRole('button', { name: a.done }).click();
		await expect(sam).toHaveURL(/\/room\/screens$/);
		await expect(sam.locator(SHEET)).toBeHidden();
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room$/);
		await expect(sam.locator(SHEET)).toHaveCount(0);
	});

	test('C-09-AT-06: a screen joins while it is open; Done lands on /room/screens and Back never reopens the sheet', async ({
		browser,
		world
	}) => {
		await openScreen(browser, world, true);
		const sam = await world.openPhone('Sam');
		await sam.goto('/room');
		await openScreens(sam);
		await openAdd(sam);
		await openScreen(browser, world);
		await expect(sam.locator(SHEET)).toContainText('Added', { timeout: 15_000 });
		await sam.locator(SHEET).getByRole('button', { name: a.done }).click();
		await expect(sam).toHaveURL(/\/room\/screens$/);
		await expect(sam.locator(SHEET)).toBeHidden();
		await expect(sam.locator('[data-screen="C-08"] [data-screen-id]')).toHaveCount(2);
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room$/);
		await expect(sam.locator(SHEET)).toHaveCount(0);
	});

	test('C-09-AT-08: with screens locked, a cold /room/screens/add opens C-24, never the sheet', async ({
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
		await sam.goto('/room/screens/add');
		const locked = sam.locator('[data-region="locked"]');
		await expect(locked).toContainText('Screens is locked');
		await expect(sam.locator(SHEET)).toHaveCount(0);
		expect((await sam.request.post('/api/room/screens/invite', { data: {} })).status()).toBe(403);
		await locked.getByRole('button', { name: 'Close', exact: true }).click();
		await expect(sam).toHaveURL(/\/room\/screens$/);
		await expect(locked).toBeHidden();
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
		const retry = sam.locator(SHEET).getByRole('button', { name: en.state.tryAgain });
		await expect(retry).toBeVisible({ timeout: 10_000 });
		await sam.waitForTimeout(1_500);
		expect(posts).toBe(2);
		await retry.click();
		await expect.poll(() => posts).toBe(3);
	});

	// AT-04's frames: the prototype's `#addscreen` at p390, p320 t130 and w1280.
	test('frames: C-09 over C-08', async ({ browser, world }) => {
		const dir = process.env.ADD_SHOTS;
		test.skip(!dir, 'ADD_SHOTS unset');
		await openScreen(browser, world, true);
		const sam = await world.openPhone('Sam');
		for (const [width, height, text] of [
			[390, 844, false],
			[320, 640, true],
			[1280, 800, false]
		] as const) {
			await sam.setViewportSize({ width, height });
			await sam.goto('/room/screens/add');
			if (text) await sam.evaluate(() => (document.documentElement.dataset.text = '130'));
			await expect(sam.locator(`${SHEET} [data-region="qr"]`)).toContainText(a.caption, { timeout: 10_000 });
			await sam.waitForTimeout(500);
			await sam.screenshot({ path: `${dir}/c09-route-${width}${text ? '-t130' : ''}.png` });
		}
	});
});
