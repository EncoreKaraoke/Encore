// S-08 Removed from the room in a real browser (S-08 §10), on the dev server. The removal itself, Back and the
// restore are tests/playwright/specs/probe/removed.spec.ts, on a real build.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { quality, watchQuality, formatFailures } from '../parity/quality';
import { en } from '$lib/copy/en';

/** `S08_SHOTS=<dir>` writes each quality(page) frame there, for the PR. */
const SHOTS = process.env.S08_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const REMOVED = '/removed?at=theo&state=removed';
const S08 = '[data-screen="S-08"]';
const start = (page: Page) => page.getByRole('link', { name: en.state.removed.joinAnother });
const again = (page: Page) => page.getByRole('link', { name: en.state.removed.joinAgain });
const VIEWPORTS = {
	p320: { width: 320, height: 640 },
	p390: { width: 390, height: 844 },
	t768: { width: 768, height: 1024 },
	w1280: { width: 1280, height: 800 }
} as const;

test.describe.configure({ mode: 'default' });
// As in s02.spec: the old pages' service worker serves vite dev's modules from its cache and the next page never
// hydrates. A dev-server artifact.
test.use({ serviceWorkers: 'block' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	process.env.ENCORE_FIXTURES = '1';
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame', 'body');
	await context.close();
});
test.afterAll(async () => gallery?.stop());
test.afterEach(async ({ page }, info) => {
	if (info.status === info.expectedStatus) return;
	await info.attach('vite.log', { body: gallery?.log() ?? '' });
	await info.attach('page.txt', { body: page.url() });
});

async function open(page: Page, url = REMOVED): Promise<void> {
	await page.goto(gallery.baseURL + url);
	// Focused on mount, so hydrated: a click before then is the browser's own, which pushes.
	await expect(page.locator(`${S08} h1`)).toBeFocused();
}

test('S-08-AT-06: the copy names Alex; a cold load says The host and Join again goes to /join', async ({ page }) => {
	await page.setViewportSize(VIEWPORTS.p390);
	await open(page);
	await expect(page.locator(`${S08} h1`)).toHaveText(en.state.removed.title);
	await expect(page.locator(S08)).toContainText(en.state.removed.body('Alex'));
	await expect(start(page)).toBeVisible();
	await expect(again(page)).toBeVisible();
	await expect(page.locator('[data-region="nowbar"]')).toHaveCount(0);
	// ENC-NGSH-004 (removed): the title and line alone, no disc.
	await expect(page.locator(`${S08} [data-region="moment-head"] .disc`)).toHaveCount(0);
	await open(page, '/removed?at=duet&state=removed');
	await expect(page.locator(S08)).toContainText(en.state.removed.body('Alex'));
	await open(page, '/removed');
	await expect(page.locator(S08)).toContainText(en.state.removed.body());
	await expect(page.locator(S08)).toContainText('The host removed you.');
	await expect(again(page)).toHaveAttribute('href', '/join');
});

test('S-08-AT-01: at 320 × 640, Join another room is in the viewport', async ({ page }) => {
	await page.setViewportSize(VIEWPORTS.p320);
	await open(page);
	await expect(start(page)).toBeInViewport({ ratio: 1 });
});

test('S-08-AT-07: focus is on the heading; Tab reaches Join another room, then Join again, which opens G-01 at /join/PINE42', async ({
	page
}) => {
	await page.setViewportSize(VIEWPORTS.p390);
	await open(page);
	await expect(page.locator(`${S08} h1`)).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(start(page)).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(again(page)).toBeFocused();
	const before = await page.evaluate(() => history.length);
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(gallery.baseURL + '/join/PINE42');
	// A phone that isn't kept: G-01 (its name view, or Finding while the preview is on the way), never S-03's 404.
	await expect(page.locator('[data-screen="G-01"]')).toBeAttached();
	expect(await page.evaluate(() => history.length), 'Join again replaces /removed').toBe(before);
});

test('Join another room replaces /removed with G-02 at /join (S-08 §6)', async ({ page }) => {
	await page.setViewportSize(VIEWPORTS.p390);
	await open(page);
	const before = await page.evaluate(() => history.length);
	await start(page).click();
	await expect(page).toHaveURL(gallery.baseURL + '/join');
	await expect(page.locator('[data-screen="G-02"]')).toBeVisible();
	expect(await page.evaluate(() => history.length)).toBe(before);
});

test('S-08-AT-08: reduced motion, no animation runs', async ({ page }) => {
	await page.setViewportSize(VIEWPORTS.p390);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await open(page);
	await page.waitForTimeout(400);
	expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

for (const [vp, size] of Object.entries(VIEWPORTS))
	test(`S-08-AT-02: quality(page) at ${vp}`, async ({ page }) => {
		await page.setViewportSize(size);
		await watchQuality(page);
		await open(page);
		const failures = await quality(page, { mainAction: `${S08} [data-region="moment-actions"] a` });
		expect(failures, formatFailures(failures)).toEqual([]);
		if (SHOTS) await page.screenshot({ path: join(SHOTS, `S-08-${vp}.png`) });
	});
