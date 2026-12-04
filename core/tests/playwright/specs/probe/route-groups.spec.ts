// ENC-SHELL-001 (01 §3; AR-08, AR-09, DS-13; DL-BLD-58): the (client) and (moment) route groups on a real build.
//   * Previewed (ENCORE_PREVIEW_UI=1): a (client) page → /turn → back never reconnects the socket, both roots are
//     data-ui="enc", and a sheet's module loads only when its shallow route opens.
//   * Not previewed, as every box runs today: both groups answer 404, and the old screens are untouched.
// shortcut: /search and /turn are stand-ins until G-06 and the turn screens switch; Discover moves to `/` with G-05.
import { test, expect } from '../../world/fixtures';
import { withTurn } from '../../world/turns';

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
		await page.goto('/search');
		await expect(page.locator('[data-stand-in="search"]')).toBeVisible();
		await expect.poll(() => sockets.length).toBe(1);
		await expect(page.locator('[data-ui="enc"]')).toHaveCount(1);

		await page.locator('[data-stand-in="search"] a').click();
		await expect(page).toHaveURL(/\/turn$/);
		await expect(page.locator('[data-stand-in="turn"]')).toBeVisible();
		await expect(page.locator('[data-ui="enc"]')).toHaveCount(1);
		await page.locator('[data-stand-in="turn"] a').click();
		await expect(page).toHaveURL(/\/search$/);
		await page.goBack();
		await expect(page).toHaveURL(/\/turn$/);
		// Still the first socket: the moves never dialled again.
		await page.waitForTimeout(500);
		expect(sockets).toHaveLength(1);
		await worker.stop();
	});

	test('AR-08: a sheet module loads only when it opens', async ({ world }) => {
		const page = await world.openPhone('Bo');
		await page.goto('/search');
		await expect(page.locator('[data-stand-in="search"]')).toBeVisible();
		await page.waitForLoadState('networkidle');
		const later: string[] = [];
		page.on('request', (r) => {
			if (r.resourceType() === 'script') later.push(r.url());
		});
		const url = page.url();
		await page.locator('[data-stand-in="search"]').getByRole('button', { name: 'Leave the room' }).click();
		// The stand-in's sheet is the S-06 confirm, an alertdialog.
		await expect(page.getByRole('alertdialog')).toBeVisible();
		// The sheet came in its own chunk, fetched on open; the URL stays.
		expect(later.length).toBeGreaterThan(0);
		expect(page.url()).toBe(url);
		// Back closing it, with no entry of its own, is history-rules.spec.ts's (AR-34).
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
