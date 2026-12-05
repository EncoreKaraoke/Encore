// ENC-DISC-109 (G-09; D-09, AR-31): All crates on a real build, previewed (DL-BLD-58), in a real room where Sam made
// two crates of three made songs each.
// shortcut: no fixtures run in this build, so the `?at=` parity pairs (AT-04), `?at=late` and `?state=` cases of
// AT-05/AT-06 land with the fixture-backed probes, as G-05's and G-07's do; the order rules (featured, then the phase's
// crate) are unit-tested in all-crates.test.ts. Back lands on /discover until G-05's switch PR (#2010) moves Discover
// to /.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';

/** Sam joined, three songs made, and two crates of all three: Belters then Duets. */
async function room(world: World) {
	const worker = await startFakeWorker(world);
	const page = await world.openPhone('Sam');
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, page, q);
	const lib = (await page.request.get('/api/library').then((r) => r.json())) as { library: { id: string }[] };
	const songIds = lib.library.map((m) => m.id);
	const ids: Record<string, string> = {};
	for (const name of ['Belters', 'Duets']) {
		const made = await page.request.post('/api/room/crates', { data: { name } });
		expect(made.ok(), name).toBe(true);
		const id = ((await made.json()) as { data: { id: string } }).data.id;
		const items = await page.request.put(`/api/room/crates/${id}/items`, { data: { op: 'add-many', songIds } });
		expect(items.ok(), name).toBe(true);
		ids[name] = id;
	}
	await page.setViewportSize({ width: 390, height: 844 });
	return { worker, page, ids };
}
const tiles = (page: Page) => page.locator('[data-region="crates-grid"] li');
const sub = (page: Page) => page.locator('[data-region="crates"] .sub');

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('G-09-AT-03, AT-05, AT-07, AT-08: See all → the tiles in order → keys open a crate → Back, Back; featuring moves Duets first', async ({
		world
	}, testInfo) => {
		test.setTimeout(180_000);
		const { worker, page, ids } = await room(world);
		try {
			await page.goto('/discover');
			await page.locator('[data-region="crate-tiles"]').getByRole('link', { name: 'See all' }).click();
			await expect(page).toHaveURL(/\/crates$/);
			await expect(page.getByRole('heading', { level: 2, name: 'All crates' })).toBeVisible();
			await expect(tiles(page)).toHaveCount(2);
			await expect(tiles(page).first()).toContainText('Belters');
			await expect(tiles(page).first()).toContainText('3 ready');
			await expect(sub(page)).toHaveText('Hand-picked by Sam for tonight.');
			await page.screenshot({ path: testInfo.outputPath('g09-arrive-390.png') });

			// AT-08: once loaded, with reduced motion, nothing runs.
			await page.emulateMedia({ reducedMotion: 'reduce' });
			await expect
				.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length))
				.toBe(0);
			await page.emulateMedia({ reducedMotion: null });

			// AT-05: featuring Duets (H-10's room control) moves it first, starred, and the sub line stays as it was; the room's
			// `featuredCrateId` reorders the tiles in place, with no refetch.
			const put = await page.request.put('/api/room/featured-crate', { data: { crateId: ids.Duets } });
			expect(put.ok()).toBe(true);
			await expect(tiles(page).first()).toContainText('Duets');
			await expect(tiles(page).first()).toContainText('3 ready · Featured');
			await expect(sub(page)).toHaveText('Hand-picked by Sam for tonight.');
			await page.screenshot({ path: testInfo.outputPath('g09-featured-390.png') });

			// AT-07: Back → tiles in reading order (the title is the arrival target, not a tab stop); Enter opens one.
			await page.getByRole('heading', { level: 2 }).focus();
			await page.keyboard.press('Shift+Tab');
			await expect(page.getByRole('button', { name: 'Back to Discover' })).toBeFocused();
			await page.keyboard.press('Tab');
			await expect(tiles(page).nth(0).getByRole('link')).toBeFocused();
			await page.keyboard.press('Tab');
			await expect(tiles(page).nth(1).getByRole('link')).toBeFocused();
			await page.keyboard.press('Enter');
			// AT-03: a tile pushes the crate; Back is All crates, Back again Discover.
			await expect(page).toHaveURL(new RegExp(`/crates/${ids.Belters}$`));
			await expect(page.getByRole('heading', { level: 2, name: 'Belters' })).toBeVisible();
			await page.goBack();
			await expect(page).toHaveURL(/\/crates$/);
			await page.getByRole('button', { name: 'Back to Discover' }).click();
			await expect(page).toHaveURL(/\/discover$/);
		} finally {
			await worker.stop();
		}
	});

	test('G-09-AT-01, AT-02: at 320 with 130 % text the first tile is in view; every tile is 48 px or more at each size', async ({
		world
	}, testInfo) => {
		test.setTimeout(180_000);
		const { worker, page } = await room(world);
		try {
			await page.goto('/crates');
			await expect(tiles(page)).toHaveCount(2);
			for (const [width, height] of [
				[320, 568],
				[390, 844],
				[768, 1024],
				[1280, 800]
			] as const) {
				await page.setViewportSize({ width, height });
				for (const size of ['', '130%']) {
					await page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
					for (const box of await tiles(page).getByRole('link').all())
						expect((await box.boundingBox())!.height, `${width} ${size}`).toBeGreaterThanOrEqual(48);
					// No sideways scroll at any size (the page scrolls vertically only).
					expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
				}
			}
			await page.setViewportSize({ width: 320, height: 568 });
			await page.evaluate(() => (document.documentElement.style.fontSize = '130%'));
			const b = (await tiles(page).first().boundingBox())!;
			expect(b.y >= 0 && b.y + b.height <= 568).toBe(true);
			await page.screenshot({ path: testInfo.outputPath('g09-320-130.png') });
		} finally {
			await worker.stop();
		}
	});

	test('G-09-AT-06: no crates is the empty card with Search', async ({ world }, testInfo) => {
		const page = await world.openPhone('Sam');
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/crates');
		await expect(page.getByText('No crates yet')).toBeVisible();
		await page.screenshot({ path: testInfo.outputPath('g09-empty-390.png') });
		await page.getByRole('link', { name: 'Search' }).click();
		await expect(page).toHaveURL(/\/search$/);
	});
});

test('unpreviewed, /crates is live since group 3 switched (DL-BLD-58, #2007)', async ({ world }) => {
	const page = await world.openPhone('Sam');
	const res = await page.goto('/crates');
	expect(res?.status()).toBe(200);
});
