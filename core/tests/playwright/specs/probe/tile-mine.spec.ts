// C2 `mine` (app.css `.add.mine`): a song already in your songs reads as the prototype's ✓ Added pill. On a cold load
// the room's snapshot, which says what's yours, comes over the socket after the page draws; the pill shifts nothing
// as it comes (CLAIM 11).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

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

test('a cold Discover with a song in your songs: its tile is the ✓ Added pill, and nothing shifts', async ({
	world
}) => {
	test.setTimeout(150_000);
	const worker = await startFakeWorker(world, { seconds: 120 });
	try {
		const maya = await world.openPhone('Maya');
		const ben = await world.openPhone('Ben');
		for (const q of ['caroline', 'prayer', 'believin']) await readySong(world, maya, q);
		// Maya sings and Sue is next, so Ben's Add queues his turn rather than starting it.
		await queueReady(maya, 'caroline');
		await queueReady(await world.openPhone('Sue'), 'prayer');
		await queueReady(ben, 'believin');

		const page = await ben.context().newPage();
		await page.setViewportSize({ width: 390, height: 844 });
		const cls = await watchShifts(page);
		await page.routeWebSocket(/\/ws/, async (ws) => {
			const server = ws.connectToServer();
			ws.onMessage((m) => server.send(m));
			let first = true;
			server.onMessage(async (m) => {
				if (first) await new Promise((r) => setTimeout(r, 1_000));
				first = false;
				ws.send(m);
			});
		});
		await page.goto('/');
		const pill = page.locator('[data-song-card] button[data-kind="mine"][data-pill]').first();
		await expect(pill).toBeVisible({ timeout: 15_000 });
		await expect(pill).toHaveText('Added');
		await page.waitForTimeout(800);
		expect(await cls()).toBeLessThan(0.01);
	} finally {
		await worker.stop();
	}
});
