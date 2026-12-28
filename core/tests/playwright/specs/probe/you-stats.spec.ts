// ENC-NGBE-006 (NEW-06, AT-BE-07): the You hero's stats line, from `GET /api/me/stats` answered through a route (a
// fresh room has no ended night). One line under your chip; with no history it is absent.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import type { MeStats } from '$lib/contract/nights';

const LINE = '[data-screen="G-29"] [data-region="me"] [data-region="stats"]';
const shotDir = process.env.PLAYLIST_SHOTS;

const stats = (page: Page, data: MeStats) =>
	page.route('**/api/me/stats', (r) =>
		r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, data }) })
	);

test('AT-BE-07: with stats the You hero shows them on one line', async ({ world }) => {
	const page = await world.openPhone('Jo');
	await stats(page, { songs: 23, nights: 6, cheers: 214 });
	await page.goto('/you');
	const line = page.locator(LINE);
	await expect(line).toHaveText(en.you.home.stats(23, 6, 214));
	await expect(line).toHaveText('23 songs · 6 nights · 214 cheers');
	// One line, at 390 and 360.
	for (const width of [390, 360]) {
		await page.setViewportSize({ width, height: 844 });
		const box = (await line.boundingBox())!;
		const lh = await line.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
		expect(box.height).toBeLessThan(lh * 1.5);
		if (shotDir) await page.screenshot({ path: `${shotDir}/you-${width}.png` });
	}
});

test('AT-BE-07: with no history the line is absent', async ({ world }) => {
	const page = await world.openPhone('Mo');
	let read = false;
	await page.route('**/api/me/stats', (r) => {
		read = true;
		return r.fulfill({
			contentType: 'application/json',
			body: JSON.stringify({ ok: true, data: { songs: 0, nights: 0, cheers: 0 } })
		});
	});
	await page.goto('/you');
	await expect.poll(() => read).toBe(true);
	await expect(page.locator('[data-screen="G-29"] [data-region="me"]')).toBeVisible();
	await expect(page.locator(LINE)).toHaveCount(0);
	if (shotDir) await page.screenshot({ path: `${shotDir}/you-guest-390.png` });
});
