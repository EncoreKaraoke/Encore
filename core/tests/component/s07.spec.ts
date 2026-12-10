// S-07 Party's over in a real browser (S-07 §10), on the dev server with the fixture door. The end itself, Back, and
// Undo by the host are tests/playwright/specs/probe/ended.spec.ts, on a real build.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Page, type WebSocketRoute } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { toastSaying } from '../playwright/world/toast';
import { quality, watchQuality, formatFailures, setBigText } from '../parity/quality';
import { en } from '$lib/copy/en';

/** `S07_SHOTS=<dir>` writes each quality(page) frame there, for the PR. */
const SHOTS = process.env.S07_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const ENDED = '/ended?at=finale&state=ended';
const S07 = '[data-screen="S-07"]';
const e = en.state.ended;
const keep = (page: Page) => page.getByRole('button', { name: e.keep });
const night = (page: Page) => page.getByRole('link', { name: e.seeNight });
const VIEWPORTS = {
	p320: { width: 320, height: 640 },
	p390: { width: 390, height: 844 },
	t768: { width: 768, height: 1024 },
	w1280: { width: 1280, height: 800 }
} as const;

test.describe.configure({ mode: 'default' });
// As in s08.spec: the old pages' service worker serves vite dev's modules from its cache. A dev-server artifact.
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

// The gallery phone has no session, so the real socket would refuse it and the page would read as reconnecting. A
// quiet socket stands in: the page's data is its load (`?state=ended`), and `drop` takes the connection away.
const socket = { drop: false, open: [] as WebSocketRoute[] };
test.beforeEach(async ({ page }) => {
	socket.drop = false;
	socket.open = [];
	await page.routeWebSocket(/\/ws/, (ws) => {
		if (socket.drop) return void ws.close();
		socket.open.push(ws);
	});
});

async function open(page: Page, url = ENDED): Promise<void> {
	await page.goto(gallery.baseURL + url);
	// Focused on mount, so hydrated; the facts show once the room's snapshot is in.
	await expect(page.locator(`${S07} h1`)).toBeFocused();
	await expect(page.locator(`${S07} [data-region="moment-head"] p`)).not.toBeEmpty();
}

test('S-07-AT-05: the copy at finale names Alex and Sam, Valerie, the night line and the loudest song', async ({
	page
}) => {
	await page.setViewportSize(VIEWPORTS.p390);
	await open(page);
	await expect(page.locator(`${S07} h1`)).toHaveText(e.title);
	await expect(page.locator(S07)).toContainText('Alex ended the night. Thanks for singing, Sam.');
	const facts = page.locator('[data-region="ended-facts"] li');
	// Each line is a DotLine (#4140): its items, the dots drawn between them by CSS.
	await expect(facts).toHaveCount(3);
	await expect(facts.nth(0).locator('.it')).toHaveText(['You sang Valerie', '7 people cheered']);
	await expect(facts.nth(1).locator('.it')).toHaveText(['10 songs', '7 singers', '56 cheers']);
	await expect(facts.nth(2).locator('.it')).toHaveText(['Loudest: Mr Brightside', '7 people']);
	await expect(facts.nth(2).locator('b')).toHaveText('Mr Brightside');
	await expect(page.locator('[data-region="nowbar"]')).toHaveCount(0);
});

test('S-07-AT-05: at late, you cheered everyone on', async ({ page }) => {
	await page.setViewportSize(VIEWPORTS.p390);
	await open(page, '/ended?at=late&state=ended');
	const facts = page.locator('[data-region="ended-facts"] li');
	await expect(facts.nth(0)).toHaveText(e.cheeredOn);
	await expect(facts.nth(1).locator('.it')).toHaveText(['9 songs', '6 singers', '49 cheers']);
});

test('S-07-AT-01: at 320 × 640 and 130 % text, Keep my songs is in the viewport', async ({ page }) => {
	await page.setViewportSize(VIEWPORTS.p320);
	await open(page);
	await setBigText(page, true);
	await expect(keep(page)).toBeInViewport({ ratio: 1 });
});

test('S-07-AT-07: focus on the h1; Tab reaches Keep, then See your night; Enter on Keep keeps you', async ({
	page
}) => {
	await page.setViewportSize(VIEWPORTS.p390);
	let keeps = 0;
	// The fixture phone has no session to keep; the route answers as the server does for one.
	await page.route('**/api/me/keep', (r) => {
		keeps += 1;
		return r.fulfill({ json: { ok: true, data: {} } });
	});
	await open(page);
	await page.keyboard.press('Tab');
	await expect(keep(page)).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(night(page)).toBeFocused();
	await keep(page).focus();
	await page.keyboard.press('Enter');
	await expect(toastSaying(page, en.toast.kept)).toBeVisible();
	await expect(page.locator(`${S07} [data-region="moment-actions"] > :first-child`)).toHaveText(e.seeNight);
	await expect(keep(page)).toHaveCount(0);
	expect(keeps, 'one request').toBe(1);
});

test('ended-kept: See your night is the button, no Keep', async ({ page }) => {
	await page.setViewportSize(VIEWPORTS.p390);
	await open(page, '/ended?at=finale&state=ended-kept');
	await expect(night(page)).toHaveCount(1);
	await expect(keep(page)).toHaveCount(0);
});

test('ended-by-me: Night saved with the night line, See your night, and Undo', async ({ page }) => {
	await page.setViewportSize(VIEWPORTS.p390);
	await open(page, '/ended?at=finale&state=ended-by-me');
	await expect(page.locator(`${S07} h1`)).toHaveText(e.saved);
	// The night line is a DotLine (#5387 nit 4): its items, the dots drawn between them by CSS.
	await expect(page.locator(`${S07} .it`)).toHaveText(['10 songs', '7 singers', '56 cheers']);
	await expect(page.locator('[data-region="ended-facts"]')).toHaveCount(0);
	await expect(night(page)).toBeVisible();
	await expect(page.getByRole('button', { name: e.undo })).toBeVisible();
});

test('S-07-AT-10: offline, Keep waits with the reason; See your night still works', async ({ page }) => {
	await page.setViewportSize(VIEWPORTS.p390);
	await open(page);
	socket.drop = true;
	for (const ws of socket.open) await ws.close();
	// Lean P3 (#5008): Keep dims, and its reason is the tap's toast. Within the banner's 3 s (#4990).
	await expect(keep(page)).toHaveAttribute('aria-disabled', 'true', { timeout: 6_000 });
	const reason = (await keep(page).getAttribute('aria-describedby'))!.split(' ').pop()!;
	await expect(page.locator(`[id="${reason}"]`)).toHaveText(en.state.conn.tapToast);
	await keep(page).click({ force: true });
	await expect(toastSaying(page, en.state.conn.tapToast)).toBeVisible();
	await expect(night(page)).toHaveAttribute('href', '/you/nights/tonight');
	await expect(night(page)).toBeEnabled();
});

test('S-07-AT-08: reduced motion, no animation runs', async ({ page }) => {
	await page.setViewportSize(VIEWPORTS.p390);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await open(page);
	await page.waitForTimeout(400);
	expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

test('the sign hums when motion is allowed', async ({ page }) => {
	await page.setViewportSize(VIEWPORTS.p390);
	await open(page);
	expect(await page.evaluate(() => document.getAnimations().length)).toBeGreaterThan(0);
	// The PR's GIF: the sign over one breath of the hum.
	if (SHOTS)
		for (let i = 0; i < 24; i++) {
			const path = join(SHOTS, `hum-${String(i).padStart(2, '0')}.png`);
			await page.locator(`${S07} [data-region="moment-head"]`).screenshot({ path });
			await page.waitForTimeout(150);
		}
});

for (const state of ['ended', 'ended-kept', 'ended-by-me'])
	for (const [vp, size] of Object.entries(VIEWPORTS))
		for (const big of [false, true])
			test(`S-07-AT-02: quality(page) for ${state} at ${vp}, text ${big ? 130 : 100} %`, async ({ page }) => {
				await page.setViewportSize(size);
				await watchQuality(page);
				await open(page, `/ended?at=finale&state=${state}`);
				await setBigText(page, big);
				const failures = await quality(page, {
					mainAction: `${S07} [data-region="moment-actions"] > :first-child`
				});
				expect(failures, formatFailures(failures)).toEqual([]);
				if (state === 'ended') expect((await night(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
				if (SHOTS) await page.screenshot({ path: join(SHOTS, `S-07-${state}-${vp}-t${big ? 130 : 100}.png`) });
			});
