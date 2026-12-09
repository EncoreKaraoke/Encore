// S-04 Loading on the gallery's Skeletons section: the 300 ms gate and the 5 s line (AT-05), no history entry (AT-03),
// keyboard and screen reader (AT-06), reduced motion (AT-07), and no slow line offline (AT-09). The screen-level
// checks (AT-01, AT-02, AT-04, AT-08) run in each screen's own PR, on the page that uses `Loading`.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { frameQuery } from '$lib/gallery/enc/registry';
import { en } from '$lib/copy/en';

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?section=Skeletons', '[data-state="discover"]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());
test.afterEach(async ({ page }, info) => {
	if (info.status === info.expectedStatus) return;
	await info.attach('vite.log', { body: gallery?.log() ?? '' });
	await info.attach('page.txt', { body: page.url() });
});

/** Records, on the page's own clock, when Discover's first skeleton, its content and the slow line first appear. */
function watchDiscover(page: Page) {
	return page.addInitScript(() => {
		const seen: Record<string, number> = {};
		(window as unknown as { __s04: Record<string, number> }).__s04 = seen;
		const look = () => {
			const d = document.querySelector('[data-state="discover"]');
			if (!d) return;
			const at = performance.now();
			if (d.querySelector('[data-skeleton]')) seen.skeleton ??= at;
			if (d.querySelector('[data-loaded]')) seen.loaded ??= at;
			const slow = d.querySelector('.slow');
			if (slow && seen.slow === undefined) {
				seen.slow = at;
				// Where the line lands, read the moment it does, while the wait still holds the skeleton: 1 when the
				// skeleton group follows it, 0 when it doesn't, -1 when no skeleton is there to compare with.
				const k = d.querySelector('[data-skeleton]');
				seen.slowAboveSkeleton = k
					? Number(!!(slow.compareDocumentPosition(k) & Node.DOCUMENT_POSITION_FOLLOWING))
					: -1;
			}
		};
		new MutationObserver(look).observe(document, { subtree: true, childList: true });
		// And every 16 ms, as AT-05 asks, in case a block came and went between two mutations.
		setInterval(look, 16);
	});
}

async function open(page: Page, extra = '', reduceMotion = false): Promise<void> {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.emulateMedia({ reducedMotion: reduceMotion ? 'reduce' : 'no-preference' });
	const q = frameQuery({ frame: 'phone', text: 100, phase: 'peak', reduceMotion, section: 'Skeletons' });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}${extra}`);
	// Attached, not visible: once a short wait settles, the harness's content is an empty marker.
	await page.locator('[data-state="discover"][data-began]').waitFor({ state: 'attached' });
}

type Seen = { began: number; skeleton?: number; loaded?: number; slow?: number; slowAboveSkeleton?: number };
const read = (page: Page): Promise<Seen> =>
	page.evaluate(() => ({
		began: Number(document.querySelector('[data-state="discover"]')!.getAttribute('data-began')),
		...(window as unknown as { __s04: Record<string, number> }).__s04
	}));

test('S-04-AT-05: a 250 ms wait shows no skeleton at all', async ({ page }) => {
	await watchDiscover(page);
	await open(page, '&delay=250');
	await page.locator('[data-state="discover"] [data-loaded]').waitFor({ state: 'attached' });
	await page.waitForTimeout(400);
	const t = await read(page);
	expect(t.skeleton, 'no [data-skeleton] ever appeared').toBeUndefined();
});

test('S-04-AT-05: a 400 ms wait shows its skeleton between 300 and 350 ms; AT-03: and adds no history entry', async ({
	page
}) => {
	await watchDiscover(page);
	await open(page, '&delay=400');
	const entries = await page.evaluate(() => history.length);
	await page.locator('[data-state="discover"] [data-loaded]').waitFor({ state: 'attached' });
	const t = await read(page);
	expect(t.skeleton! - t.began).toBeGreaterThanOrEqual(300);
	expect(t.skeleton! - t.began).toBeLessThanOrEqual(350);
	expect(await page.locator('[data-state="discover"] [data-skeleton]').count(), 'the blocks are gone').toBe(0);
	expect(await page.evaluate(() => history.length)).toBe(entries);
});

test('S-04-AT-05: a 6 s wait says "Taking longer than usual." at 5.0 to 5.1 s', async ({ page }) => {
	test.setTimeout(30_000);
	await watchDiscover(page);
	await open(page, '&delay=6000');
	const slow = page.locator('[data-state="discover"] .slow');
	await expect(slow).toContainText(en.state.slow.title, { timeout: 6_000 });
	const t = await read(page);
	// The line's 5 s run from Loading's Date.now() (whole ms), taken as it mounts, a moment before the page's
	// performance.now() `began`, so a line on time can read a few ms under 5 000 here (#4482: 4 999.9).
	expect(t.slow! - t.began).toBeGreaterThanOrEqual(4_995);
	expect(t.slow! - t.began).toBeLessThanOrEqual(5_100);
	// Placed above the skeleton group, under the page's title row: read by the watcher as the line appeared, since the
	// 6 s wait may have settled (and taken the skeleton away) by the time this test reads anything.
	expect(t.slowAboveSkeleton, 'the slow line sits above the skeleton it appeared with').toBe(1);
});

test('S-04-AT-06: Tab never lands on a skeleton, and "Loading song ideas" is in a role=status', async ({ page }) => {
	await open(page);
	const discover = page.locator('[data-state="discover"]');
	await discover.locator('[data-skeleton]').first().waitFor();
	await expect(discover.getByRole('status')).toHaveText(en.state.loading.ideas);
	// The blocks themselves are hidden from assistive tech.
	expect(await discover.locator('[data-skeleton] [aria-hidden="true"]').count()).toBe(3);
	for (let i = 0; i < 30; i++) {
		await page.keyboard.press('Tab');
		const onSkeleton = await page.evaluate(() => !!document.activeElement?.closest('[data-skeleton]'));
		expect(onSkeleton, `Tab ${i + 1}`).toBe(false);
	}
});

test('S-04-AT-07: with reduced motion nothing runs, and nothing finite lasts over 1 ms', async ({ page }) => {
	await open(page, '', true);
	await page.locator('[data-state="discover"] [data-skeleton]').first().waitFor();
	const anims = await page.evaluate(() =>
		document.getAnimations().map((a) => ({
			state: a.playState,
			duration: Number(a.effect?.getComputedTiming().duration ?? 0),
			iterations: Number(a.effect?.getComputedTiming().iterations ?? 1)
		}))
	);
	expect(anims.filter((a) => a.state === 'running')).toEqual([]);
	expect(anims.filter((a) => Number.isFinite(a.iterations) && a.duration > 1)).toEqual([]);
});

test('S-04-AT-09: offline, a long wait shows its blocks and loading words but never the slow line', async ({
	page
}) => {
	test.setTimeout(30_000);
	await open(page);
	const offline = page.locator('[data-state="discover-offline"]');
	await offline.locator('[data-skeleton]').first().waitFor();
	await page.waitForTimeout(5_300);
	await expect(offline.locator('.slow')).toHaveCount(0);
	await expect(offline.getByRole('status')).toHaveText(en.state.loading.ideas);
	await expect(page.locator('[data-state="slow-offline"] .slow')).toHaveCount(0);
	// Online, the same long wait does say so.
	await expect(page.locator('[data-state="slow"] .slow')).toContainText(en.state.slow.title);
});
