// ENC-SHELL-001 (01 §3; AR-08, AR-09, DS-13; DL-BLD-58): the (client) and (moment) route groups on a real build.
//   * Previewed (ENCORE_PREVIEW_UI=1): a (client) page → /turn → back never reconnects the socket, both roots are
//     data-ui="enc", and a sheet's module loads only when its shallow route opens.
//   * Not previewed, as every box runs today: both groups answer 404, and the old screens are untouched; Room
//     settings (`/room`, #2821) is the one switched group, live for everyone, and its old pages are 404.
// shortcut: Discover moves to `/` with G-05. No (client) screen
// links into /turn yet outside a turn of yours, so the test puts a plain link on the page (the router takes any).
import { test, expect } from '../../world/fixtures';
import { withTurn } from '../../world/turns';
import { joinData } from '../../world/join';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import type { Page } from '@playwright/test';

const YOU = '[data-screen="G-29"]';
/** A plain in-app link to `href`, clicked: the app's router takes it, as it does any link on the page. */
async function follow(page: Page, href: string): Promise<void> {
	await page.evaluate((to) => {
		const a = Object.assign(document.createElement('a'), { href: to, textContent: to });
		a.dataset.testLink = '';
		document.querySelector('main')!.append(a);
	}, href);
	await page.locator('a[data-test-link]').click();
}

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('AR-09: Discover → /turn → Discover keeps one socket; both roots are data-ui="enc"', async ({ world }) => {
		test.setTimeout(120_000);
		// /turn needs a turn of yours (AR-31), so Ana waits behind Zed's.
		const { page, worker } = await withTurn(world, 'Ana');
		const sockets: string[] = [];
		page.on('websocket', (ws) => {
			if (ws.url().includes('role=phone')) sockets.push(ws.url());
		});
		await page.goto('/you');
		await expect(page.locator(YOU)).toBeVisible();
		await expect.poll(() => sockets.length).toBe(1);
		await expect(page.locator('[data-ui="enc"]')).toHaveCount(1);

		await follow(page, '/turn');
		await expect(page).toHaveURL(/\/turn$/);
		// Waiting, or the stand-in for a turn screen not built yet.
		await expect(page.locator('[data-region="turn"], [data-stand-in="turn"]').first()).toBeVisible();
		await expect(page.locator('[data-ui="enc"]')).toHaveCount(1);
		await follow(page, '/you');
		await expect(page).toHaveURL(/\/you$/);
		await page.goBack();
		await expect(page).toHaveURL(/\/turn$/);
		// Still the first socket: the moves never dialled again.
		await page.waitForTimeout(500);
		expect(sockets).toHaveLength(1);
		await worker.stop();
	});

	test('AR-08: a sheet module loads only when it opens', async ({ world }) => {
		const page = await world.openPhone('Bo');
		await page.goto('/you');
		await page.locator('[data-region="nowbar"] .open').click();
		const room = page.locator('[data-room-row]');
		await expect(room).toBeVisible();
		await page.waitForLoadState('networkidle');
		const later: string[] = [];
		page.on('request', (r) => {
			if (r.resourceType() === 'script') later.push(r.url());
		});
		// The drawer's Room sheet is a lazy sheet (H-05): its chunk is fetched when it opens, not with the page.
		await room.click();
		await expect.poll(() => later.length).toBeGreaterThan(0);
	});

	test('#2644: the toaster chunk is fetched once the page settles, before any toast, and not mounted', async ({
		world,
		browser
	}) => {
		const ctx = await browser.newContext({ baseURL: world.baseURL, serviceWorkers: 'block' });
		const page = await ctx.newPage();
		const headers = { origin: world.baseURL };
		expect((await page.request.post('/api/join', { data: joinData(world.code, 'Dee'), headers })).ok()).toBe(true);
		let fetched = 0;
		page.on('response', async (r) => {
			if (r.url().includes('/_app/immutable/') && r.url().endsWith('.js'))
				// The toaster entry's export name survives minifying; a sheet's tap guard also names the attribute.
				if ((await r.text().catch(() => '')).includes('as SonnerToaster')) fetched++;
		});
		await page.goto('/you');
		await expect(page.locator(YOU)).toBeVisible();
		await expect.poll(() => fetched, { message: 'the toaster chunk was not fetched once the page settled' }).toBe(1);
		await expect(page.locator('[data-sonner-toaster]')).toHaveCount(0);
		await ctx.close();
	});

	test('AR-08: a sheet whose chunk fails to load says so; Try again reloads, and the tap then opens it', async ({
		world,
		browser
	}) => {
		test.setTimeout(180_000);
		// Its own context with no service worker, which would serve the chunks past the route.
		const ctx = await browser.newContext({ baseURL: world.baseURL, serviceWorkers: 'block' });
		const page = await ctx.newPage();
		const headers = { origin: world.baseURL };
		expect((await page.request.post('/api/join', { data: joinData(world.code, 'Cal'), headers })).ok()).toBe(true);
		// The toaster is a lazy chunk too, and may share chunks with the sheet (#2644): a real toast loads it first, so
		// this tests the sheet's failure and not how the bundle happens to be split.
		const worker = await startFakeWorker(world);
		for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, page, q);
		await page.goto('/discover');
		await page.locator('[data-shelf="ready-tonight"]').getByRole('button', { name: /^Add / }).first().click();
		await expect(page.locator('[data-sonner-toast]')).toBeVisible({ timeout: 10_000 });
		// Discover's You chip, a client-side move, so the toaster stays loaded; the drawer's Room sheet is the lazy sheet.
		await page.getByRole('link', { name: /^You: / }).click();
		await expect(page.locator(YOU)).toBeVisible();
		await page.locator('[data-region="nowbar"] .open').click();
		const room = page.locator('[data-room-row]');
		await expect(room).toBeVisible();
		await page.waitForLoadState('networkidle');
		// From here every chunk is refused, as a dropped connection would.
		const chunk = (u: URL) => u.pathname.startsWith('/_app/immutable/') && u.pathname.endsWith('.js');
		await ctx.route(chunk, (route) => route.abort());
		await room.click();
		const fail = page.getByRole('alert').filter({ hasText: "Couldn't load this" });
		await expect(fail).toBeVisible();
		await expect(page.locator('[data-room-sheet]')).toHaveCount(0);
		await ctx.unroute(chunk);
		// The browser keeps the failed import for the page's life, so Try again reloads (the drawer's own entry, opened
		// cold), and the tap then opens it.
		await Promise.all([page.waitForEvent('load'), fail.getByRole('button', { name: 'Try again' }).click()]);
		await expect(page).toHaveURL(/\/(now|line)$/);
		await room.click();
		await expect(page.locator('[data-room-sheet]')).toBeVisible();
		await ctx.close();
		await worker.stop();
	});
});

test('DL-BLD-58: without ENCORE_PREVIEW_UI the new groups answer 404 and the old phone is unchanged', async ({
	world
}) => {
	const page = await world.openPhone('Cy');
	// /discover, /browse and /crates too: a streamed page load must not race the layout's gate into a 200 (the #2475
	// review).
	for (const path of ['/search', '/turn', '/discover', '/browse/ready', '/crates', '/crates/any', '/surprise'])
		expect((await page.request.get(path)).status(), path).toBe(404);
	await page.goto('/');
	await expect(page.locator('[data-ui="enc"]')).toHaveCount(0);
});

// ENC-ROOM-090 (#2821): Room settings has switched. Its pages are served to everyone, previewed or not, and the old
// /settings room pages are gone with no redirect (01 §2.5): an ordinary 404. You and This machine are untouched.
test('#2821: unpreviewed, /room and its pages are live and the old /settings room pages answer 404', async ({
	world
}) => {
	const page = await world.openPhone('Cy');
	for (const path of ['/room', '/room/turns', '/room/screens', '/room/people', '/room/host']) {
		const res = await page.request.get(path, { maxRedirects: 0 });
		expect(res.status(), path).toBe(200);
	}
	await page.goto('/room');
	await expect(page.locator('[data-screen="C-01"]')).toBeVisible();
	for (const path of ['/settings', '/settings/behind', '/settings/people', '/settings/ready', '/settings/screens']) {
		const res = await page.request.get(path, { maxRedirects: 0 });
		expect(res.status(), path).toBe(404);
	}
	for (const path of ['/settings/you', '/settings/server'])
		expect((await page.request.get(path, { maxRedirects: 0 })).status(), path).toBe(200);
});
