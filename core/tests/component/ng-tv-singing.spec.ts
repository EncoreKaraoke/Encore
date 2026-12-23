// ENC-NGTV-004 on the gallery (next-gen tv.md §4 Singing, §7): the next-gen header over the lyric box alone.
// AT-TV-11: "Get ready · <next>" leaves the lyric box's rect alone. AT-TV-12: a duet's key shows above the lyrics for
// ~3 s and the duet group's rect is the same with and without it. A screenshot per page fails on drift.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { frameQuery } from '$lib/gallery/enc/registry';
import { t } from '$lib/copy/en-tv';

test.describe.configure({ mode: 'default' });

const SECTION = 'NG-TV-singing';
const READY = '[data-part="duet-key-3s"] .stage';
// The TV's own root size (TvApp, 04 TV-02), so 1rem is 16 px at 960 × 540 and scales with the set.
const TV_ROOT = 'html { font-size: min(calc(100vw / 60), calc(100vh / 33.75)) !important; }';

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), `/components/enc/frame?frame=tv&section=${SECTION}`, READY);
	await context.close();
});
test.afterAll(async () => gallery?.stop());

async function open(page: Page, width = 960, height = 540): Promise<void> {
	await page.setViewportSize({ width, height });
	const q = frameQuery({ frame: 'tv', phase: 'peak', reduceMotion: true, section: SECTION });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.addStyleTag({ content: TV_ROOT });
	await page.locator(READY).waitFor();
}

/** A box relative to its page's screen, rounded to a tenth of a pixel. */
async function rectOf(page: Page, id: string, sel: string) {
	return page.locator(`[data-part="${id}"]`).evaluate((s, sel) => {
		const o = s.getBoundingClientRect();
		const r = s.querySelector(sel)!.getBoundingClientRect();
		return [r.left - o.left, r.top - o.top, r.width, r.height].map((v) => Math.round(v * 10) / 10);
	}, sel);
}
/** Every lyric row's box on a page. */
async function rowsOf(page: Page, id: string) {
	return page.locator(`[data-part="${id}"]`).evaluate((s) => {
		const o = s.getBoundingClientRect();
		return [...s.querySelectorAll('.lyrics > .ly')].map((l) => {
			const r = l.getBoundingClientRect();
			return [r.left - o.left, r.top - o.top, r.width, r.height].map((v) => Math.round(v * 10) / 10);
		});
	});
}

for (const [w, h] of [
	[1920, 1080],
	[3840, 2160],
	[1280, 720]
])
	test(`AT-TV-11, AT-TV-12: the lyric box and the duet group keep their rects at ${w}`, async ({ page }) => {
		await open(page, w, h);
		expect(await rectOf(page, 'ondeck', '.lyrics')).toEqual(await rectOf(page, 'singing', '.lyrics'));
		expect(await rowsOf(page, 'ondeck')).toEqual(await rowsOf(page, 'singing'));
		expect(await rectOf(page, 'duet-key', '.lyrics')).toEqual(await rectOf(page, 'duet', '.lyrics'));
		expect(await rowsOf(page, 'duet-key')).toEqual(await rowsOf(page, 'duet'));
	});

test('AT-TV-11: the last 20 s read "Get ready" and the next singer; the lyrics stay', async ({ page }) => {
	await open(page);
	const left = page.locator('[data-part="ondeck"] [data-slot="left"]');
	await expect(left.locator('[data-slot="word"]')).toHaveText(t.tv.header.getReady);
	await expect(left).toContainText('Priya');
	await expect(page.locator('[data-part="singing"] [data-slot="word"]')).toHaveText(t.tv.header.singing);
	await expect(page.locator('[data-part="ondeck"] .ly[data-role="cur"]')).toContainText('Sing it loud');
});

test('the stage is the header and the lyric box: no bottom band, no cheer lane', async ({ page }) => {
	await open(page);
	for (const id of ['singing', 'ondeck', 'duet', 'duet-key']) {
		const s = page.locator(`[data-part="${id}"]`);
		await expect(s.locator('[data-tv-header]')).toHaveCount(1);
		await expect(s.locator('footer, .lane')).toHaveCount(0);
	}
});

test('AT-TV-12: the key names each voice by its mark, above the lyrics, taking no space', async ({ page }) => {
	await open(page);
	const key = page.getByRole('note', { name: t.tv.singing.key }).first();
	await expect(page.locator('[data-part="duet-key"] [data-key-strip]')).toBeVisible();
	await expect(page.locator('[data-part="duet"] [data-key-strip]')).toHaveCount(0);
	await expect(key.getByRole('img', { name: 'Bo' })).toHaveAttribute('data-voice', 'a');
	await expect(key.getByRole('img', { name: 'Kai' })).toHaveAttribute('data-voice', 'b');
	const k = await rectOf(page, 'duet-key', '[data-key-strip]');
	const head = await rectOf(page, 'duet-key', '[data-tv-header]');
	const first = (await rowsOf(page, 'duet-key'))[0]!;
	expect(k[1]).toBeGreaterThanOrEqual(head[1] + head[3]);
	expect(k[1] + k[3]).toBeLessThanOrEqual(first[1]);
	// Each duet row is marked by its voice's shape; the line not sung keeps its mark, dimmed.
	const rows = page.locator('[data-part="duet"] .lyrics > .ly');
	await expect(rows.nth(0).locator('svg[data-voice="a"]')).toHaveAttribute('aria-label', 'Bo');
	await expect(rows.nth(1).locator('svg[data-voice="b"]')).toHaveAttribute('aria-label', 'Kai');
	const mark = rows.nth(1).locator('.mk');
	const dim = await mark.evaluate((e) => Number(getComputedStyle(e).opacity));
	expect(dim).toBeLessThan(1);
});

for (const [w, h] of [
	[1920, 1080],
	[1280, 720]
])
	test(`AT-TV-12: a tall first line (two rows) stays clear of the key at ${w}`, async ({ page }) => {
		await open(page, w, h);
		const k = await rectOf(page, 'duet-key-tall', '[data-key-strip]');
		const first = (await rowsOf(page, 'duet-key-tall'))[0]!;
		expect(first[3], 'the first line is two rows').toBeGreaterThan(1.5 * (await rowsOf(page, 'duet'))[0]![3]);
		expect(k[1] + k[3]).toBeLessThanOrEqual(first[1]);
	});

test('AT-TV-12: the key goes after ~3 s', async ({ page }) => {
	// The page's clock stands still from before it loads, so the key's 3 s count only as the test runs them.
	await page.clock.install({ time: new Date('2026-12-22T21:00:00Z') });
	await page.clock.pauseAt(new Date('2026-12-22T21:00:01Z'));
	await open(page);
	const key = page.locator('[data-part="duet-key-3s"] [data-key-strip]');
	await expect(key).toBeVisible();
	await page.clock.runFor(2_900);
	await expect(key).toBeVisible();
	await page.clock.runFor(200);
	await expect(key).toHaveCount(0);
});

test('AT-TV-12: a fresh `now` for the same turn (a pause, a break, a join) does not bring the key back', async ({
	page
}) => {
	await page.clock.install({ time: new Date('2026-12-22T21:00:00Z') });
	await page.clock.pauseAt(new Date('2026-12-22T21:00:01Z'));
	await open(page);
	const part = page.locator('[data-part="duet-key-3s"]');
	const key = part.locator('[data-key-strip]');
	await page.clock.runFor(3_100);
	await expect(key).toHaveCount(0);
	const before = Number(await part.getAttribute('data-deltas'));
	// The stage gets a new `now` object every second; 4 more of them, and the key stays gone.
	for (let i = 0; i < 4; i++) {
		await page.clock.runFor(1_000);
		await expect(key).toHaveCount(0);
	}
	expect(Number(await part.getAttribute('data-deltas'))).toBeGreaterThanOrEqual(before + 4);
});

test('every page matches its shot at 960 × 540', async ({ page }) => {
	await open(page);
	for (const id of ['singing', 'ondeck', 'duet', 'duet-key'])
		await expect(page.locator(`[data-part="${id}"]`)).toHaveScreenshot(`ng-tv-singing-${id}.png`);
});
