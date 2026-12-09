// #2728: a cold wide load of a Room settings page holds still. The split view's Ready for tonight tag counts the room's
// checks and this phone's hidden ones, which only the client has, so the server renders no tag rather than "Ready";
// it lands at the row's end, where nothing moves. Fresh context, no service worker, split, at 100 % and 130 % text.
import type { BrowserContext } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { joinData } from '../../world/join';

const NAV = '[data-region="room-areas"]';
const READY_ROW = `${NAV} a[href="/room"]`;

test.describe('previewed', () => {
	// The split takes a 55em column: 1280 splits at 100 % text, 130 % needs 1440 (C-01-AT-09).
	const VIEW = { 100: { width: 1280, height: 800 }, 130: { width: 1440, height: 900 } } as const;
	const CASES = ['/room/turns', '/room/sound'].flatMap((path) =>
		([100, 130] as const).map((text) => [path, text] as const)
	);
	for (const [path, text] of CASES)
		test(`#2728: a cold wide load of ${path} at ${text} % shifts nothing, and the tag says what's left`, async ({
			world,
			browser
		}) => {
			let ctx: BrowserContext | undefined;
			try {
				ctx = await browser.newContext({
					baseURL: world.baseURL,
					serviceWorkers: 'block',
					viewport: VIEW[text]
				});
				// The text size is the phone's from its first paint, as a system setting is (TVS-35's form). It goes in
				// at document start, as a sheet the document adopts (no node for the parser to place): added at
				// DOMContentLoaded, a slow runner can paint the page at 100 % first, and the 130 % rem sizes landing
				// after it move the whole shell as one shift.
				if (text !== 100)
					await ctx.addInitScript((t) => {
						const sheet = new CSSStyleSheet();
						sheet.replaceSync(`html{font-size:${t}% !important}`);
						document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
					}, text);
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
				expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(
					`${(16 * text) / 100}px`
				);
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
