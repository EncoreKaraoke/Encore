// S-04 Loading on a real page, previewed (DL-BLD-58), with its list held back in the browser (#1995): AT-08, the swap
// from skeleton rows to rows shifts nothing (CLS < 0.01) on a row list (My playlists); AT-09, offline while the list is
// on the way shows S-01's banner and never S-04's slow line.
// shortcut: AT-08's Discover half needs its streamed lists late, which only the server can do: a client navigation
// waits for a held data request before it swaps pages, and a cold load's lists arrive with the page. It comes with a
// fixture that can release a hold.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';

const SKELETON = '[data-loading]';
const ROWS = '[data-region="playlists"] a';

/** Every layout shift not caused by input, summed from the page's first paint. */
async function watchShifts(page: Page): Promise<() => Promise<number>> {
	await page.addInitScript(() => {
		const w = window as unknown as { __cls: number };
		w.__cls = 0;
		new PerformanceObserver((list) => {
			for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[])
				if (!e.hadRecentInput) w.__cls += e.value;
		}).observe({ type: 'layout-shift', buffered: true });
	});
	return () => page.evaluate(() => (window as unknown as { __cls: number }).__cls);
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('S-04-AT-08: My playlists, its list 2 s late: the rows take the skeleton rows’ place with CLS < 0.01', async ({
		world
	}) => {
		const page = await world.openPhone('Bo');
		for (const name of ['Road trip', 'Shower songs', 'Maybe one day'])
			expect((await page.request.post('/api/me/playlists', { data: { name } })).ok()).toBe(true);
		const cls = await watchShifts(page);
		await page.route('**/api/me/playlists', async (r) => {
			if (r.request().method() !== 'GET') return r.continue();
			await delay(2_000);
			await r.continue();
		});
		await page.goto('/playlists');
		await expect(page.locator(SKELETON).first()).toBeVisible({ timeout: 5_000 });
		// Only the swap counts: the Now bar settles as the room's snapshot lands, before the list does.
		await page.waitForTimeout(1_000);
		const before = await cls();
		await expect(page.locator(ROWS)).toHaveCount(3, { timeout: 10_000 });
		await page.waitForTimeout(500);
		expect((await cls()) - before).toBeLessThan(0.01);
	});

	test('S-04-AT-09: offline while My playlists is on the way: the banner shows, the slow line never does', async ({
		world
	}) => {
		const page = await world.openPhone('Cy');
		// The list never answers.
		await page.route('**/api/me/playlists', (r) => (r.request().method() === 'GET' ? undefined : r.continue()));
		await page.goto('/playlists');
		await expect(page.locator(SKELETON).first()).toBeVisible({ timeout: 5_000 });
		await page.context().setOffline(true);
		// S-01's banner after its 3 s; S-04's slow line would come at 5 s.
		await expect(page.locator('[data-region="conn-banner"]')).toContainText(en.nowbar.reconnecting, {
			timeout: 15_000
		});
		await page.waitForTimeout(6_000);
		await expect(page.locator(SKELETON).first()).toBeVisible();
		await expect(page.getByText(en.state.slow.title)).toHaveCount(0);
		await page.context().setOffline(false);
	});
});
