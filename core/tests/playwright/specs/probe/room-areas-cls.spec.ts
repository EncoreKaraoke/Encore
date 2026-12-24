// #2728: a cold wide load of a Room settings page holds still. On the wide canvas the page opens on the right of Room
// settings' two panes (ENC-NGSET-014, NG-072), the list beside it, whose late Crates count lands unseen-first. Fresh
// context, no service worker.
import type { BrowserContext } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { joinData } from '../../world/join';

test.describe('previewed', () => {
	for (const path of ['/room/turns', '/room/sound'])
		test(`#2728: a cold wide load of ${path} shifts nothing`, async ({ world, browser }) => {
			let ctx: BrowserContext | undefined;
			try {
				ctx = await browser.newContext({
					baseURL: world.baseURL,
					serviceWorkers: 'block',
					viewport: { width: 1280, height: 800 }
				});
				await ctx.addInitScript(() => {
					const w = window as unknown as { __shifts: string[] };
					w.__shifts = [];
					new PerformanceObserver((list) => {
						for (const e of list.getEntries() as unknown as {
							value: number;
							hadRecentInput: boolean;
							sources: { node?: Node | null }[];
						}[])
							if (!e.hadRecentInput)
								w.__shifts.push(
									`${e.value} ${e.sources.map((s) => (s.node as Element | null)?.outerHTML?.slice(0, 80)).join(' | ')}`
								);
					}).observe({ type: 'layout-shift', buffered: true });
				});
				const page = await ctx.newPage();
				const headers = { origin: world.baseURL };
				expect((await page.request.post('/api/join', { data: joinData(world.code, 'Fen'), headers })).ok()).toBe(true);
				await page.goto(path);
				await expect(page.locator('.enc-canvas [data-region="room-page"]'), 'the canvas is up').toBeVisible();
				await page.waitForTimeout(1000);
				await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
				expect(await page.evaluate(() => (window as unknown as { __shifts: string[] }).__shifts)).toEqual([]);
			} finally {
				await ctx?.close();
			}
		});
});
