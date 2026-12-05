// S-09 Room is waking up, on `vite dev` with the fixture door (D-32): `?state=waking` makes the client layouts answer
// as a box still starting, so S-09 shows at the requested URL. What it says, that it is the only thing there (no Now
// bar, no control), its server render, its retry schedule, and that nothing moves with reduced motion.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(180_000);
	process.env.ENCORE_FIXTURES = '1';
	gallery = await startGallery('/components/enc/frame');
});
test.afterAll(async () => gallery?.stop());

const WAKING = '[data-screen="S-09"]';

async function open(page: Page, path: string, size = { width: 390, height: 844 }) {
	await page.setViewportSize(size);
	await page.goto(gallery.baseURL + path);
	await expect(page.locator(WAKING)).toBeVisible({ timeout: 30_000 });
}

test('S-09-AT-01, AT-08, AT-14: at 320 and 130 % the box is starting, in the box’s words, with nothing else on screen', async ({
	page
}) => {
	await open(page, '/join?at=doors&state=waking', { width: 320, height: 640 });
	await page.evaluate(() => (document.documentElement.dataset.text = '130'));
	const screen = page.locator(WAKING);
	await expect(screen.getByRole('heading', { name: 'The box is starting' })).toBeInViewport({ ratio: 1 });
	await expect(screen.getByText('The party opens in a moment.', { exact: true })).toBeInViewport();
	await expect(screen.getByRole('status', { name: 'Waiting for the box' })).toBeAttached();
	const text = (await screen.innerText()).toLowerCase();
	for (const word of ['server', 'machine', 'worker']) expect(text).not.toContain(word);
	// No Now bar, no drawer, no toast, and two skeleton shelves of three tiles.
	await expect(page.locator('[data-region="nowbar"]')).toHaveCount(0);
	await expect(page.locator('[data-region="toast"]')).toHaveCount(0);
	await expect(screen.locator('[data-skeleton="shelf"]')).toHaveCount(2);
	await expect(screen.locator('[data-skeleton="shelf"] .tile')).toHaveCount(6);
});

test('S-09-AT-06, AT-03: no control to tab to; focus starts on the heading; the URL is the one asked for', async ({
	page
}) => {
	await open(page, '/discover?at=doors&state=waking');
	await expect(page.locator(`${WAKING} h2`)).toBeFocused();
	expect(await page.locator(`${WAKING} a, ${WAKING} button, ${WAKING} input`).count()).toBe(0);
	expect(new URL(page.url()).pathname).toBe('/discover');
	const before = await page.evaluate(() => history.length);
	await page.waitForTimeout(2_000);
	expect(await page.evaluate(() => history.length)).toBe(before);
});

test('S-09-AT-13: a cold load returns the heading and paragraph in the HTML', async ({ request }) => {
	const html = await (await request.get(`${gallery.baseURL}/join?at=doors&state=waking`)).text();
	expect(html).toContain('The box is starting');
	expect(html).toContain('The party opens in a moment.');
	expect(html).not.toContain('This page tries again by itself.');
});

// #2539: a page load runs beside its layout's, so a page whose own load fails (an unknown crate, night or song is its
// 404) must not take S-09's place while the box is starting.
for (const path of ['/crates/nope', '/room/crates/nope', '/you/nights/nope', '/duet/nope', '/discover', '/join/PINE42'])
	test(`#2539: ${path} while the box is starting is S-09, never the page's own error`, async ({ page }) => {
		const res = await page.request.get(`${gallery.baseURL}${path}?state=waking`);
		expect(res.status()).toBe(200);
		await open(page, `${path}?state=waking`);
		await expect(page.locator('[data-screen="S-02"], [data-screen="S-03"]')).toHaveCount(0);
	});

test('S-09-AT-05: between tries it waits 1 s, 2 s, then 4 s (±20 %), each try re-running the layout’s load', async ({
	page
}) => {
	// The waits themselves, as RetryLoop arms them: a gap between two requests also holds the try's own answer and
	// render, which under host load took seconds (#2860). `vite dev` keeps names, so its timer is the one set to `run`.
	await page.addInitScript(() => {
		const waits: number[] = [];
		(window as unknown as { __waits: number[] }).__waits = waits;
		const set = window.setTimeout;
		window.setTimeout = ((fn: TimerHandler, ms?: number, ...rest: unknown[]) => {
			if (typeof fn === 'function' && fn.name === 'run') waits.push(ms ?? 0);
			return set(fn, ms, ...rest);
		}) as typeof window.setTimeout;
	});
	const tries: string[] = [];
	page.on('request', (r) => r.url().includes('__data.json') && tries.push(r.url()));
	await open(page, '/discover?at=doors&state=waking');
	const waits = () => page.evaluate(() => (window as unknown as { __waits: number[] }).__waits.slice());
	await expect.poll(async () => (await waits()).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(3);
	const [one, two, four] = await waits();
	expect(one, 'the wait after the first retry (1 s)').toBeGreaterThanOrEqual(800);
	expect(one, 'the wait after the first retry (1 s)').toBeLessThanOrEqual(1_200);
	expect(two, 'the wait after the second (2 s)').toBeGreaterThanOrEqual(1_600);
	expect(two, 'the wait after the second (2 s)').toBeLessThanOrEqual(2_400);
	expect(four, 'the wait after the third (4 s)').toBeGreaterThanOrEqual(3_200);
	expect(four, 'the wait after the third (4 s)').toBeLessThanOrEqual(4_800);
	// Each try re-ran the layout's load: one data request per try.
	expect(tries.length).toBeGreaterThanOrEqual(3);
});

test('S-09-AT-07: with reduced motion the spinner and shimmer are still', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await open(page, '/join?at=doors&state=waking');
	const running = await page.evaluate(
		() =>
			document
				.querySelector('[data-screen="S-09"]')!
				.getAnimations({ subtree: true })
				.filter((a) => a.playState === 'running').length
	);
	expect(running).toBe(0);
});
