// The phone faces on a cold first load (#2701). They are `optional`, so a face that misses the first layout is never
// used; a phone page's `Link` header names the three files ahead of Kit's stylesheets, so they land before it. Read
// off the painted glyphs (CDP), on a fresh context with no service worker or cache.
import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { joinData } from '../../world/join';

// A segmented choice's label is set in the sign face (C13); the page's heading is too.
const CHIP = '[data-slot="toggle-group-item"]';

/** The families Chromium drew a node's glyphs with. */
async function painted(page: Page, selector: string): Promise<string[]> {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('DOM.enable');
	await cdp.send('CSS.enable');
	const { root } = await cdp.send('DOM.getDocument');
	const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
	const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
	return fonts.map((f) => f.familyName);
}

test.describe('previewed', () => {
	for (const [path, title] of [
		['/room/turns', 'Turns'],
		['/room/sound', 'Sound and output']
	] as const)
		for (const viewport of [
			{ width: 1280, height: 800 },
			{ width: 390, height: 844 }
		])
			test(`#2701: a cold first load of ${path} at ${viewport.width} paints its labels in the sign face`, async ({
				world,
				browser
			}) => {
				let ctx: BrowserContext | undefined;
				try {
					ctx = await browser.newContext({ baseURL: world.baseURL, serviceWorkers: 'block', viewport });
					const page = await ctx.newPage();
					const headers = { origin: world.baseURL };
					expect((await page.request.post('/api/join', { data: joinData(world.code, 'Fen'), headers })).ok()).toBe(
						true
					);
					const res = await page.goto(path);
					expect(res?.headers()['link']).toMatch(/^<\/fonts\/asap-condensed-700\.woff2>; rel=preload/);
					await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
					await expect(page.locator(CHIP).first()).toBeVisible();
					await page.evaluate(() => document.fonts.ready);
					expect(await painted(page, CHIP)).toEqual(['Asap Condensed']);
				} finally {
					await ctx?.close();
				}
			});
});
