// ENC-ROOM-408 (C-08): Screens at /room/screens on a real build, previewed (DL-BLD-58), in a real room with a real
// TV and a second /tv as the Kitchen tablet.
// shortcut: AT-02's quality sweep, AT-04's parity, AT-10's reduced motion and the Fix strip (it needs a screen's
// drift report) land with the fixture-backed probes.
import type { Browser, Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';

const PAGE = '[data-screen="C-08"]';
const list = (p: Page) => p.locator(`${PAGE} [data-region="screen-list"]`);
const cardLink = (p: Page, name: string) => list(p).getByRole('link', { name: new RegExp(`^${name}`) });
const sheet = (p: Page) => p.locator('[data-region="screen-sheet"]');
const toast = (p: Page, text: string) => p.locator('[data-sonner-toast]').filter({ hasText: text });

/** A /tv on its own context: `real` carries the room's TV cookie, any other is a second screen. */
async function openScreen(browser: Browser, world: World, real = false): Promise<Page> {
	const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, baseURL: world.baseURL });
	if (real) await ctx.addCookies([world.tvCookie]);
	const page = await ctx.newPage();
	await page.goto(`/tv?room=${encodeURIComponent(world.code)}`);
	return page;
}
async function openScreens(p: Page, n: number): Promise<void> {
	await p.goto('/room/screens');
	await expect(p.getByRole('heading', { level: 1, name: 'Screens' })).toBeVisible();
	await expect(list(p).getByRole('link')).toHaveCount(n, { timeout: 15_000 });
}
/** The screens named as the spec's "Living room TV" and "Kitchen tablet"; answers the tablet's id. */
async function kitchen(p: Page): Promise<string> {
	const rows = (await (await p.request.get('/api/room/screens')).json()).data as { id: string; main: boolean }[];
	const name = async (id: string, n: string) =>
		expect((await p.request.patch(`/api/room/screens/${id}`, { data: { name: n } })).ok()).toBe(true);
	await name(rows.find((s) => s.main)!.id, 'Living room TV');
	const id = rows.find((s) => !s.main)!.id;
	await name(id, 'Kitchen tablet');
	return id;
}

test.describe('previewed', () => {
	test('C-08-AT-03, AT-09: a card opens its sheet at /room/screens/{id}; Back and Forward; Enter saves the name and focus returns; a cold load opens it', async ({
		browser,
		world
	}) => {
		await openScreen(browser, world, true);
		await openScreen(browser, world);
		const sam = await world.openPhone('Sam');
		await openScreens(sam, 2);
		const tvCard = list(sam).getByRole('link').first();
		await expect(tvCard).toContainText('Main');
		await expect(tvCard).toContainText('In sync');
		const second = cardLink(sam, 'Screen 2');
		await expect(second).toContainText('Everything');
		const id = await second.evaluate((a) => a.closest('[data-screen-id]')!.getAttribute('data-screen-id')!);

		await second.click();
		await expect(sam).toHaveURL(new RegExp(`/room/screens/${id}$`));
		await expect(sheet(sam).getByRole('heading', { name: 'Screen 2' })).toBeFocused();
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room\/screens$/);
		await expect(sheet(sam)).toHaveCount(0);
		await sam.goForward();
		await expect(sheet(sam)).toBeVisible();

		const field = sheet(sam).getByLabel('Name');
		await field.fill('Kitchen tablet');
		await field.press('Enter');
		await expect(sheet(sam)).toHaveCount(0);
		await expect(sam).toHaveURL(/\/room\/screens$/);
		await expect(toast(sam, 'Saved Kitchen tablet. Shows: Everything.')).toBeVisible();
		await expect(cardLink(sam, 'Kitchen tablet')).toBeFocused();

		await sam.goto(`/room/screens/${id}`);
		await expect(sheet(sam).getByRole('heading', { name: 'Kitchen tablet' })).toBeFocused();
		await expect(sam.locator(PAGE)).toBeVisible();
		await sam.goto('/room/screens/nope');
		await expect(sheet(sam).getByRole('heading', { name: 'That screen was removed' })).toBeVisible();
	});

	test('C-08-AT-06: Remove → toast with Undo and Taken out tonight; Undo puts it back; Let it back in restores it', async ({
		browser,
		world
	}) => {
		await openScreen(browser, world, true);
		await openScreen(browser, world);
		const sam = await world.openPhone('Sam');
		const id = await kitchen(sam);
		await openScreens(sam, 2);
		const gone = sam.locator(`${PAGE} [data-region="screens-gone"]`);

		await cardLink(sam, 'Kitchen tablet').click();
		const del = sam.waitForRequest((r) => r.method() === 'DELETE' && r.url().endsWith(`/api/room/screens/${id}`));
		await sheet(sam).getByRole('button', { name: 'Remove this screen' }).click();
		await del;
		await expect(sheet(sam)).toHaveCount(0);
		const removed = toast(sam, 'Removed Kitchen tablet');
		await expect(removed).toBeVisible();
		await expect(removed).toContainText('On the TV: Sam took Kitchen tablet out');
		await expect(gone).toContainText('Taken out tonight');
		await expect(gone).toContainText('Kitchen tablet');
		await expect(list(sam).getByRole('link')).toHaveCount(1);

		await removed.getByRole('button', { name: 'Undo' }).click();
		await expect(cardLink(sam, 'Kitchen tablet')).toBeVisible();
		await expect(gone).toHaveCount(0);

		await cardLink(sam, 'Kitchen tablet').click();
		await sheet(sam).getByRole('button', { name: 'Remove this screen' }).click();
		await expect(gone).toContainText('Kitchen tablet');
		const restore = sam.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith(`/${id}/restore`));
		await gone.getByRole('button', { name: 'Let it back in' }).click();
		await restore;
		await expect(toast(sam, 'Kitchen tablet is back in the party.')).toBeVisible();
		await expect(cardLink(sam, 'Kitchen tablet')).toBeVisible();
	});

	test('C-08-AT-07, AT-05: only the TV shows the empty card and a sheet with no Remove; the TV dropped shows Reconnecting and Reload the TV', async ({
		browser,
		world
	}) => {
		const tv = await openScreen(browser, world, true);
		const sam = await world.openPhone('Sam');
		await openScreens(sam, 1);
		await expect(sam.locator(`${PAGE} [data-region="only-tv"]`)).toContainText('Only the TV');
		await list(sam).getByRole('link').first().click();
		await expect(sheet(sam)).toContainText("The main TV can't be removed.");
		await expect(sheet(sam).getByRole('button', { name: 'Remove this screen' })).toHaveCount(0);
		await sheet(sam).getByRole('button', { name: 'Close', exact: true }).click();
		await expect(sheet(sam)).toHaveCount(0);

		await tv.context().close();
		const card = list(sam).locator('[data-screen-id]').first();
		await expect(card).toContainText('Reconnecting', { timeout: 15_000 });
		await expect(card).toContainText('The TV lost its connection.');
		const reload = sam.waitForRequest(
			(r) => r.method() === 'POST' && /\/api\/room\/screens\/[^/]+\/reload$/.test(r.url())
		);
		await card.getByRole('button', { name: 'Reload the TV' }).click();
		await reload;
		await expect(toast(sam, 'Reloading the TV…')).toBeVisible();
	});

	test('C-08-AT-08: locked, the plate shows and a card or Add a screen opens C-24; offline the buttons are off', async ({
		browser,
		world
	}) => {
		await openScreen(browser, world, true);
		await openScreen(browser, world);
		const alex = await world.openPhone('Alex');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: ['screens'], all: false } })).ok()).toBe(
			true
		);
		const sam = await world.openPhone('Sam');
		await sam.goto('/room/screens');
		await expect(sam.locator(`${PAGE} [data-region="lock-plate"]`)).toContainText('Alex is the host');
		const locked = sam.locator('[data-region="locked"]');
		await list(sam).getByRole('button').first().click();
		await expect(locked).toContainText('Screens is locked');
		// C-24's shared sheet (#5120), with its Ask.
		await expect(locked.getByRole('button', { name: 'Ask Alex' })).toBeVisible();
		await locked.getByRole('button', { name: 'Close', exact: true }).click();
		await sam.getByRole('button', { name: 'Add a screen' }).click();
		await expect(locked).toBeVisible();
		const forced = await sam.request.patch('/api/room/screens/tv', { data: { name: 'Mine' } });
		expect(forced.status()).toBe(403);
		// A cold load of a screen's own URL while locked shows C-24, never the live sheet; closing it leaves the entry.
		const id = await list(sam).locator('[data-screen-id]').first().getAttribute('data-screen-id');
		await sam.goto(`/room/screens/${id}`);
		await expect(locked).toContainText('Screens is locked');
		await expect(sam.locator('[data-region="screen-sheet"]')).toHaveCount(0);
		await expect(sam.getByRole('button', { name: 'Remove this screen' })).toHaveCount(0);
		await locked.getByRole('button', { name: 'Close', exact: true }).click();
		await expect(sam).toHaveURL(/\/room\/screens$/);
		await expect(locked).toBeHidden();

		await openScreens(alex, 2);
		await alex.context().setOffline(true);
		await expect(alex.getByRole('button', { name: 'Add a screen' })).toBeDisabled();
		await alex.context().setOffline(false);
	});

	test('C-08-AT-08 (#5164 review): a lock landing with a screen sheet up goes to C-24 over /room/screens once, also after C-24 has opened before', async ({
		browser,
		world
	}) => {
		await openScreen(browser, world, true);
		const alex = await world.openPhone('Alex');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		const lock = async (locks: string[]) =>
			expect((await alex.request.put('/api/room/host/locks', { data: { locks, all: false } })).ok()).toBe(true);
		await lock(['screens']);
		const sam = await world.openPhone('Sam');
		await sam.goto('/room/screens');
		const locked = sam.locator('[data-region="locked"]');
		// C-24 once first, so its sheet is already loaded when the lock lands: without this step the bug doesn't show.
		await list(sam).getByRole('button').first().click();
		await expect(locked).toContainText('Screens is locked');
		await locked.getByRole('button', { name: 'Close', exact: true }).click();
		await expect(locked).toBeHidden();

		await lock([]);
		await expect(list(sam).getByRole('link')).toHaveCount(1, { timeout: 15_000 });
		await list(sam).getByRole('link').first().click();
		await expect(sheet(sam)).toBeVisible();
		await expect(sam).toHaveURL(/\/room\/screens\/[^/]+$/);
		await sam.evaluate(() => {
			const w = window as unknown as { __pops: number };
			w.__pops = 0;
			addEventListener('popstate', () => w.__pops++);
		});
		await lock(['screens']);
		await expect(locked).toContainText('Screens is locked');
		await expect(sam).toHaveURL(/\/room\/screens$/);
		await expect(sheet(sam)).toHaveCount(0);
		// Settled: one pop for the sheet's entry, not a Back/Forward loop.
		await sam.waitForTimeout(1_500);
		await expect(sam).toHaveURL(/\/room\/screens$/);
		expect(await sam.evaluate(() => (window as unknown as { __pops: number }).__pops)).toBe(1);
		await expect(locked).toBeVisible();
	});

	test('C-08-AT-01: at 320 with 130 % text, Add a screen is in view without scrolling', async ({ browser, world }) => {
		await openScreen(browser, world, true);
		await openScreen(browser, world);
		const sam = await world.openPhone('Sam');
		await sam.setViewportSize({ width: 320, height: 640 });
		await openScreens(sam, 2);
		await sam.evaluate(() => (document.documentElement.style.fontSize = '130%'));
		await expect(sam.getByRole('button', { name: 'Add a screen' })).toBeInViewport();
		expect(await sam.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	});

	// The PR's frames: SCREENS_SHOTS=<dir> writes them; any other run skips this.
	test('frames: C-08 at 390 and 320, and the sheet', async ({ browser, world }) => {
		const dir = process.env.SCREENS_SHOTS;
		test.skip(!dir, 'SCREENS_SHOTS unset');
		await openScreen(browser, world, true);
		await openScreen(browser, world);
		const sam = await world.openPhone('Sam');
		await kitchen(sam);
		for (const width of [390, 320]) {
			await sam.setViewportSize({ width, height: 844 });
			await openScreens(sam, 2);
			await expect(cardLink(sam, 'Living room TV')).toContainText('In sync', { timeout: 15_000 });
			await sam.waitForTimeout(400);
			await sam.screenshot({ path: `${dir}/c08-${width}.png` });
		}
		await cardLink(sam, 'Kitchen tablet').click();
		await expect(sheet(sam)).toBeVisible();
		await sam.waitForTimeout(600);
		await sam.screenshot({ path: `${dir}/c08-sheet-320.png` });
	});
});
