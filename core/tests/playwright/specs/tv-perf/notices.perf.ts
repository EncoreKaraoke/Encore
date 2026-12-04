// ENC-TVF-009 (DL-OWN-03): the room-notice rows of the gallery's TV-notices section, at base, pass the throttled trace at
// both rates: 0 long tasks, 0 frames over 50 ms.
import { test, expect } from '@playwright/test';
import { startGallery, type Gallery } from '../../world/gallery';
import { frameQuery } from '$lib/gallery/enc/registry';
import { tvPerf, TV_RATES, TV_VIEWPORT } from '../../world/tv';

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(180_000);
	gallery = await startGallery('/components/enc/frame');
});
test.afterAll(async () => gallery?.stop());

for (const rate of TV_RATES)
	test(`room notices at ${rate}× CPU: 0 long tasks, 0 frames over 50 ms, 60 fps`, async ({ browser }, testInfo) => {
		const ctx = await browser.newContext({ viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
		try {
			const page = await ctx.newPage();
			const q = frameQuery({ frame: 'tv', text: 100, phase: 'peak', reduceMotion: false, section: 'TV-notices' });
			await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
			await page.locator('[data-case="queue"] [data-region="notice"]').waitFor();
			expect(await tvPerf(page, { seconds: 5, rate, state: 'notices', testInfo })).toEqual([]);
		} finally {
			await ctx.close();
		}
	});
