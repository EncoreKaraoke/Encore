// #2728: a cold wide load of a Room settings page holds still. The split view's Ready for tonight tag counts the room's
// checks and this phone's hidden ones, which only the client has, so the server renders no tag rather than "Ready";
// it lands at the row's end, where nothing moves. Fresh context, no service worker, split.
import type { BrowserContext } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { joinData } from '../../world/join';

const NAV = '[data-region="room-areas"]';
const READY_ROW = `${NAV} a[href="/room"]`;

test.describe('previewed', () => {
	// The split takes a 55em column, so 1280 splits (C-01-AT-09).
	for (const path of ['/room/turns', '/room/sound'])
		test(`#2728: a cold wide load of ${path} shifts nothing, and the tag says what's left`, async ({
			world,
			browser
		}) => {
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
				// The server has no checks to count, so it claims nothing.
				const html = await (await page.request.get(path)).text();
				const row = html.match(/<a[^>]*href="\/room"[^>]*>[\s\S]*?<\/a>/)?.[0] ?? '';
				expect(row, 'the server renders the Ready for tonight row').toContain('Ready for tonight');
				expect(row, 'the server renders no tag on it').not.toContain('data-variant');
				await page.goto(path);
				await expect(page.locator(NAV), 'the split view is up').toBeVisible();
				// A new room's TV is not paired and its sound not tested, so there is something to fix.
				await expect(page.locator(READY_ROW)).toContainText(/\d+ to fix/);
				await page.waitForTimeout(1000);
				await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
				expect(await page.evaluate(() => (window as unknown as { __shifts: string[] }).__shifts)).toEqual([]);
			} finally {
				await ctx?.close();
			}
		});
});
