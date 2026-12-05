// S-02 Error page in a real browser (S-02 §10): the dev server compiles the fixture door in (D-32), so
// `?state=error` makes the page's `load` fail and the error page renders in its place.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { quality, watchQuality, formatFailures, setBigText } from '../parity/quality';
import { en } from '$lib/copy/en';

/** `S02_SHOTS=<dir>` writes each quality(page) frame there, for the PR. */
const SHOTS = process.env.S02_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const ERROR = '/?at=theo&state=error';
const S02 = '[data-screen="S-02"]';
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
// The body is one of the two guest strings that may name the app (R8).
const QUALITY = { encoreAllowed: [en.state.error.body] };
/** quality(page), less the console line Chrome writes for the document's own 500: that response is the page. */
const ownStatus = /Failed to load resource: the server responded with a status of 500/;
async function qualityOf(page: Page, extra: Parameters<typeof quality>[1] = {}) {
	return (await quality(page, { ...QUALITY, ...extra })).filter(
		(f) => !(f.check === 'errors' && ownStatus.test(f.message))
	);
}
/** Where a link leads, resolved the way the browser resolves it (the server writes it relative). */
const leadsTo = async (page: Page) => new URL((await button(page).getAttribute('href'))!, page.url()).pathname;

test.describe.configure({ mode: 'default' });
// The old phone pages register the service worker, which then serves `vite dev`'s modules from its cache and the
// next page never hydrates. A dev-server artifact: the built worker precaches the build it ships with.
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

async function openError(page: Page, url = ERROR): Promise<void> {
	const res = await page.goto(gallery.baseURL + url);
	expect(res?.status()).toBe(500);
	await page.locator(S02).waitFor();
}

test('S-02-AT-05: "Something broke", the body and one way back; no stack, no message, no Now bar', async ({ page }) => {
	await page.setViewportSize(VIEWPORTS.p390);
	await openError(page);
	await expect(page.locator(`${S02} h2`)).toHaveText(en.state.error.title);
	await expect(page.locator(S02)).toContainText(en.state.error.body);
	expect(await leadsTo(page)).toBe('/');
	// C8's label is in the sign face: tailwind-merge once dropped `font-sign` from every Encore button.
	expect(await button(page).evaluate((a) => getComputedStyle(a).fontFamily)).toMatch(/^"?Encore Sign/);
	const text = await page.locator('body').innerText();
	expect(text).not.toMatch(/internal|Error|at .*\.(ts|js)|\/src\//);
	await expect(page.locator('[data-region="nowbar"]')).toHaveCount(0);
	await expect(page.getByText('Something went wrong')).toHaveCount(0);
});

test('S-02-AT-01: at 320 × 640 and 130 % text, Back to the room is in the viewport', async ({ page }) => {
	await page.setViewportSize(VIEWPORTS.p320);
	await openError(page);
	await setBigText(page, true);
	await expect(button(page)).toBeInViewport({ ratio: 1 });
});

test('S-02-AT-06: focus is on the heading at render; one Tab reaches the button; Enter goes to the room', async ({
	page
}) => {
	await page.setViewportSize(VIEWPORTS.p390);
	await openError(page);
	await expect(page.locator(`${S02} h2`)).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(button(page)).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(gallery.baseURL + ROOM);
});

test('S-02-AT-03 (QA-11): Back to the room replaces the broken entry, so Back goes where you were before it', async ({
	page
}) => {
	await page.setViewportSize(VIEWPORTS.p390);
	await page.goto(gallery.baseURL + '/');
	// A page with no guard (/metrics is the host's since the switch).
	await page.goto(gallery.baseURL + BEFORE);
	await openError(page);
	const before = await page.evaluate(() => history.length);
	await expect(page.locator(`${S02} h2`)).toBeFocused();
	await button(page).click();
	await expect(page).toHaveURL(gallery.baseURL + ROOM);
	await page.waitForLoadState('load');
	expect(await page.evaluate(() => history.length), 'the error entry was replaced, not pushed over').toBe(before);
	await page.goBack();
	await expect(page).toHaveURL(gallery.baseURL + BEFORE);
});

test('S-02-AT-07: reduced motion, no animation runs', async ({ page }) => {
	await page.setViewportSize(VIEWPORTS.p390);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await openError(page);
	await page.waitForTimeout(400);
	expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

test('S-02-AT-09: a 404 is not this page (S-03 renders it)', async ({ page }) => {
	const res = await page.goto(gallery.baseURL + '/no-such-page');
	expect(res?.status()).toBe(404);
	await expect(page.locator(S02)).toHaveCount(0);
});

test('S-02-AT-10: with JavaScript off, the server sends the heading, the text and a working link home', async ({
	browser
}) => {
	const context = await browser.newContext({ javaScriptEnabled: false });
	const page = await context.newPage();
	const res = await page.goto(gallery.baseURL + ERROR);
	expect(res?.status()).toBe(500);
	await expect(page.getByRole('heading', { name: en.state.error.title })).toBeVisible();
	await expect(page.getByText(en.state.error.body)).toBeVisible();
	expect(await leadsTo(page)).toBe('/');
	await button(page).click();
	await expect(page).toHaveURL(gallery.baseURL + ROOM);
	await context.close();
});

for (const [vp, size] of Object.entries(VIEWPORTS))
	for (const big of [false, true])
		test(`S-02-AT-02: quality(page) at ${vp}, text ${big ? 130 : 100} %`, async ({ page }) => {
			await page.setViewportSize(size);
			await watchQuality(page);
			await openError(page);
			await setBigText(page, big);
			// The focus walk reaches every stop (#2203), so it runs once per frame size, at text 100.
			const failures = await qualityOf(page, {
				mainAction: `${S02} [data-region="moment-actions"] a`,
				...(big ? { skip: ['focus'] as const } : {})
			});
			expect(failures, formatFailures(failures)).toEqual([]);
			if (SHOTS) await page.screenshot({ path: join(SHOTS, `S-02-${vp}-t${big ? 130 : 100}.png`) });
		});

for (const at of ['doors', 'theo', 'late'])
	test(`S-02-AT-12: at ?at=${at} the page passes contrast`, async ({ page }) => {
		await page.setViewportSize(VIEWPORTS.p390);
		await watchQuality(page);
		await openError(page, `/?at=${at}&state=error`);
		const failures = (await qualityOf(page, { skip: ['focus'] })).filter((f) => f.check === 'contrast');
		expect(failures, formatFailures(failures)).toEqual([]);
	});
