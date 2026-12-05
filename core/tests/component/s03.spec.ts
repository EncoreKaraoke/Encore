// S-03 Not found in a real browser (S-03 §10), on the dev server. Today a 404 is an unmatched path: the screens whose
// `load` throws `error(404)` (G-34's night, G-10's song, the crates and playlists) ship later and render this same page.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { joinOverHttp } from '../playwright/world/join';
import { quality, watchQuality, formatFailures, setBigText } from '../parity/quality';
import { en } from '$lib/copy/en';

/** `S03_SHOTS=<dir>` writes each quality(page) frame there, for the PR. */
const SHOTS = process.env.S03_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const NIGHT = '/you/nights/nope?at=theo';
const S03 = '[data-screen="S-03"]';
const button = (page: Page) => page.getByRole('link', { name: en.state.backToRoom });
/** Where Back to the room ends up: it leads to `/`, which sends this phone, in no room yet, on to `/join` (#2878). */
const ROOM = '/join';
const BEFORE = '/components/enc';
const VIEWPORTS = {
	p320: { width: 320, height: 640 },
	p390: { width: 390, height: 844 },
	t768: { width: 768, height: 1024 },
	w1280: { width: 1280, height: 800 }
} as const;
/** quality(page), less the console line Chrome writes for the document's own 404: that response is the page. */
const ownStatus = /Failed to load resource: the server responded with a status of 404/;
async function qualityOf(page: Page, extra: Parameters<typeof quality>[1] = {}) {
	return (await quality(page, extra)).filter((f) => !(f.check === 'errors' && ownStatus.test(f.message)));
}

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

async function openNotFound(page: Page, url = NIGHT): Promise<void> {
	const res = await page.goto(gallery.baseURL + url);
	expect(res?.status()).toBe(404);
	await page.locator(S03).waitFor();
}

test('S-03-AT-05: each way in answers 404 with "That doesn\'t exist" and one way back, never echoing the URL', async ({
	page
}) => {
	await page.setViewportSize(VIEWPORTS.p390);
	// A joined phone: a crate is a room route, which sends a phone in no room to join (AR-31a, #2878).
	const [name, value] = (await joinOverHttp(gallery.baseURL, 'Theo')).cookie.split('=') as [string, string];
	await page.context().addCookies([{ name, value, url: gallery.baseURL }]);
	// shortcut: a guest opening a hidden crate needs G-09's crate page; it adds its case here when it ships. A missing
	// playlist is G-13's own gone state (D-08).
	for (const path of ['/you/nights/nope', '/crates/nope', '/song/nope', '/no-such-page']) {
		await openNotFound(page, path);
		await expect(page.locator(`${S03} h2`)).toHaveText(en.state.notFound.title);
		await expect(page.locator(S03)).toContainText(en.state.notFound.body);
		await expect(button(page)).toBeVisible();
		expect(await page.locator('body').innerText(), path).not.toContain('nope');
		await expect(page.locator('[data-screen="S-02"], [data-region="nowbar"]')).toHaveCount(0);
	}
});

test('S-03-AT-01: at 320 × 640 and 130 % text, Back to the room is in the viewport', async ({ page }) => {
	await page.setViewportSize(VIEWPORTS.p320);
	await openNotFound(page);
	await setBigText(page, true);
	await expect(button(page)).toBeInViewport({ ratio: 1 });
});

test('S-03-AT-06: focus is on the heading at render; one Tab reaches the button', async ({ page }) => {
	await page.setViewportSize(VIEWPORTS.p390);
	await openNotFound(page);
	await expect(page.locator(`${S03} h2`)).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(button(page)).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(gallery.baseURL + ROOM);
});

test('S-03-AT-03 (QA-11): a stale link → S-03 → Back to the room replaces the 404 entry, so Back returns to the page', async ({
	page
}) => {
	// shortcut: from the gallery's /components/enc, a page with no guard (/metrics is the host's since the switch);
	// the spec's /you/nights list is G-34's.
	await page.setViewportSize(VIEWPORTS.p390);
	await page.goto(gallery.baseURL + BEFORE);
	await openNotFound(page, '/you/nights/nope');
	const before = await page.evaluate(() => history.length);
	await expect(page.locator(`${S03} h2`)).toBeFocused();
	await button(page).click();
	await expect(page).toHaveURL(gallery.baseURL + ROOM);
	await page.waitForLoadState('load');
	expect(await page.evaluate(() => history.length), 'the 404 entry was replaced, not pushed over').toBe(before);
	await page.goBack();
	await expect(page).toHaveURL(gallery.baseURL + BEFORE);
});

test('S-03-AT-07: reduced motion, no animation runs', async ({ page }) => {
	await page.setViewportSize(VIEWPORTS.p390);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await openNotFound(page);
	await page.waitForTimeout(400);
	expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

test('a 500 is still S-02, not this page', async ({ page }) => {
	await page.setViewportSize(VIEWPORTS.p390);
	const res = await page.goto(gallery.baseURL + '/?at=theo&state=error');
	expect(res?.status()).toBe(500);
	await expect(page.locator('[data-screen="S-02"]')).toBeVisible();
	await expect(page.locator(S03)).toHaveCount(0);
});

for (const [vp, size] of Object.entries(VIEWPORTS))
	for (const big of [false, true])
		test(`S-03-AT-02: quality(page) at ${vp}, text ${big ? 130 : 100} %`, async ({ page }) => {
			await page.setViewportSize(size);
			await watchQuality(page);
			await openNotFound(page);
			await setBigText(page, big);
			const failures = await qualityOf(page, { mainAction: `${S03} [data-region="moment-actions"] a` });
			expect(failures, formatFailures(failures)).toEqual([]);
			if (SHOTS) await page.screenshot({ path: join(SHOTS, `S-03-${vp}-t${big ? 130 : 100}.png`) });
		});
