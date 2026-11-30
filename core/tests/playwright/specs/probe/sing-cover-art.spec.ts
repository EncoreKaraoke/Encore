// Cover art on Sing rows (#1465). A flat row reserves a 44 px square from its first frame, so the cover arriving late
// moves nothing (CLS 0); a cover core cannot serve shows the ▶ mark, not a broken glyph; the search skeleton reserves the same
// square. Hermetic: core searches the seeded YouTube songs, and the browser's copy of /api/search gives two of them a
// cover URL on the proxy's allowed host. This page answers the good one late; the broken one goes to core, which
// cannot fetch it with no route out and answers with its blank pixel. See
// docs/FRONTEND.md § Cover art on Sing rows.
import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { openBrowseFromHome } from '../../world/actors';

const OUT = process.env.COVER_OUT;
if (OUT) mkdirSync(OUT, { recursive: true });

const ONE = 'Cover Song One';
const TWO = 'Cover Song Two with a title long enough to wrap at 320';
const THREE = 'Cover Song Three';
test.use({ youtubeSongs: [ONE, TWO, THREE] });

const GOOD = 'https://yt3.googleusercontent.com/probe-good=w120-h120-l90-rj';
const BROKEN = 'https://yt3.googleusercontent.com/probe-broken=w120-h120-l90-rj';
// A 1x1 PNG: the bytes do not matter, only that the image decodes after the row has painted.
const PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
	'base64'
);

type Shift = { value: number; at: number };

async function observeShifts(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const w = window as unknown as { __shifts: { value: number; at: number }[] };
		w.__shifts = [];
		new PerformanceObserver((list) => {
			for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean; startTime: number }[])
				if (!e.hadRecentInput) w.__shifts.push({ value: e.value, at: e.startTime });
		}).observe({ type: 'layout-shift', buffered: true });
	});
}

/** Give the first two seeded songs a cover in the browser's copy of the search answer, and hold it `delayMs`. */
async function coverSearch(page: Page, delayMs = 0): Promise<void> {
	await page.route('**/api/search?**', async (route) => {
		const res = await route.fetch();
		const body = (await res.json()) as Record<string, { title: string; thumbnail?: string }[]>;
		for (const group of Object.values(body))
			if (Array.isArray(group))
				for (const m of group) m.thumbnail = m.title.includes(ONE) ? GOOD : m.title.includes(TWO) ? BROKEN : undefined;
		if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
		await route.fulfill({ response: res, json: body });
	});
	await page.route('**/api/thumb?**', async (route) => {
		// The broken one goes to core for real: with no route out it cannot fetch, and answers on its own failure path.
		if (route.request().url().includes('probe-broken')) return route.continue();
		await new Promise((r) => setTimeout(r, 600));
		await route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
	});
}

const row = (page: Page, title: string) => page.locator(SEL.songRow, { hasText: title });

test('a cover lands in its reserved square with no layout shift, and a broken one leaves the mark', async ({
	world
}) => {
	const phone = await world.openPhone('Maya');
	await phone.setViewportSize({ width: 390, height: 844 });
	await observeShifts(phone);
	await coverSearch(phone, 900);
	await phone.reload();
	await openBrowseFromHome(phone);
	await phone.locator(SEL.search).fill('cover song');

	// THE SKELETON holds the same square the row will.
	const skel = phone.locator('[data-slot="skeleton"][data-variant="cover"]').first();
	await expect(skel).toBeVisible();
	expect(await skel.boundingBox()).toMatchObject({ width: 44, height: 44 });
	if (OUT) await shoot(phone, 'skeleton');

	await expect(row(phone, ONE)).toBeVisible({ timeout: 15_000 });
	const since = await phone.evaluate(() => performance.now());
	const cover = row(phone, ONE).locator('.cover');
	expect(await cover.boundingBox()).toMatchObject({ width: 44, height: 44 });
	const text = await row(phone, ONE).locator('.t').boundingBox();

	// The cover arrives 600 ms after the row: the square was already there, so nothing moves.
	await expect
		.poll(() => cover.locator('img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0))
		.toBe(true);
	await phone.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
	expect(await row(phone, ONE).locator('.t').boundingBox()).toEqual(text);
	const shifts = (await phone.evaluate(() => (window as unknown as { __shifts: Shift[] }).__shifts)).filter(
		(s) => s.at >= since
	);
	expect(shifts, 'the cover arriving shifted the layout').toEqual([]);

	// A cover core cannot fetch comes back as its blank pixel, so the square shows the ▶ mark, never a broken glyph.
	await expect
		.poll(
			() =>
				row(phone, TWO)
					.locator('.cover img')
					.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth === 1),
			{ timeout: 15_000 }
		)
		.toBe(true);
	await expect(row(phone, TWO).locator('.cover .ph')).toBeVisible();
	await expect(row(phone, THREE).locator('.cover img')).toHaveCount(0);
	await expect(row(phone, THREE).locator('.cover .ph')).toBeVisible();
	// The cover is the proxy's, never Google's: a phone asks only its own box.
	expect(await cover.locator('img').getAttribute('src')).toMatch(/^\/api\/thumb\?u=/);
	if (OUT) await shoot(phone, 'results');
});

async function shoot(page: Page, name: string): Promise<void> {
	for (const vp of [
		{ width: 390, height: 844 },
		{ width: 320, height: 568 }
	]) {
		await page.setViewportSize(vp);
		await page.waitForTimeout(150);
		await page.screenshot({ path: `${OUT}/${name}-${vp.width}.png` });
	}
	await page.setViewportSize({ width: 390, height: 844 });
}
