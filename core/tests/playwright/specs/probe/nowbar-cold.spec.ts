// G-18 (#2835) on a real build, previewed (DL-BLD-58): on a cold load the Now bar holds the pill's place until the
// room's snapshot lands, so the pill shifts nothing as it comes (CLS < 0.01), at 390 and at 320 × 130 %.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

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

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	for (const [width, height, big] of [
		[390, 844, false],
		[320, 640, true]
	] as const)
		test(`#2835: a cold /playlists at ${width}${big ? ' × 130 %' : ''}: the pill lands in its held place, CLS < 0.01`, async ({
			world
		}) => {
			const page = await world.openPhone('Sam');
			await page.setViewportSize({ width, height });
			if (big) await page.addInitScript(() => document.documentElement.setAttribute('data-text', '130'));
			const cls = await watchShifts(page);
			// The snapshot comes over the socket after the page draws; held back 1 s, the wait is plain to see.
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
			await page.goto('/playlists');
			await expect(page.locator('[data-region="nowbar"] .nbpill')).toBeVisible({ timeout: 15_000 });
			await page.waitForTimeout(800);
			expect(await cls()).toBeLessThan(0.01);
		});
});
