// S-04 Loading on an ENCORE_FIXTURES=1 build (#1995): every page AT-02 names, at `?at=theo&state=loading`, shows its
// skeleton and passes quality() at p320/p390/t768/w1280 × t100/t130. The lists the phone reads itself (My playlists,
// Your nights) wait on their API's hold, Your night (G-34) on its load's.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import { quality, watchQuality } from '../../../parity/quality';

const SIZES = [
	[320, 640],
	[390, 844],
	[768, 1024],
	[1280, 800]
] as const;

const PAGES: [path: string, shape: string][] = [
	['/', 'shelf'],
	['/browse/room', 'rows'],
	['/crates', 'tiles'],
	['/playlists', 'rows'],
	['/playlists/pl-shower', 'rows'],
	['/you/nights', 'rows'],
	['/you/nights/n-oct', 'story']
];

async function atSize(page: Page, width: number, height: number, big: boolean): Promise<void> {
	await page.setViewportSize({ width, height });
	await page.evaluate((on) => {
		if (on) document.documentElement.dataset.text = '130';
		else delete document.documentElement.dataset.text;
	}, big);
}

test("S-04 §5: Discover's heading shows Surprise me while the lists load, in the box it keeps when they come", async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	const surprise = page.getByRole('button', { name: 'No idea? Surprise me' });
	const head = page.locator('[data-region="discover-head"]');
	// The heading's and Surprise me's boxes, where the status line starts (its words differ once the lists come), and
	// the page's width: a rail of crates once widened it to 634 at 320, pushing Surprise me off the screen.
	const boxes = async () => [
		await head.locator('h1').boundingBox(),
		await head.locator('.surp').boundingBox(),
		(await head.locator('.status').boundingBox())?.y,
		await page.evaluate(() => document.documentElement.scrollWidth)
	];
	for (const [width, height] of [SIZES[0], SIZES[1]])
		for (const big of [false, true]) {
			await page.setViewportSize({ width, height });
			await page.goto('/?at=theo&state=loading', { waitUntil: 'commit' });
			await expect(page.locator('[data-loading="shelf"]')).toBeVisible({ timeout: 5_000 });
			await atSize(page, width, height, big);
			// Known with the page, so it is there before the lists (the prototype's `#discover/loading`, app.js:343).
			await expect(surprise).toBeVisible();
			const held = await boxes();
			await page.goto('/?at=theo');
			await atSize(page, width, height, big);
			await expect(surprise).toBeVisible();
			await expect.poll(boxes, { message: `${width} × ${big ? 130 : 100} %` }).toEqual(held);
		}
});

test('S-04-AT-01: at 320 × 640 and 130 %, the Now bar and tabs work while Discover loads, its first shelf in view', async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto('/?at=theo&state=loading', { waitUntil: 'commit' });
	const shelf = page.locator('[data-loading="shelf"]').first();
	await expect(shelf).toBeVisible({ timeout: 5_000 });
	await atSize(page, 320, 640, true);
	const top = (await shelf.boundingBox())!.y;
	expect(top, 'the first skeleton shelf starts inside the viewport').toBeGreaterThanOrEqual(0);
	expect(top).toBeLessThan(640);
	const nowbar = page.locator('[data-region="nowbar"]');
	await expect(nowbar).toBeInViewport();
	expect(await nowbar.evaluate((el) => !!el.closest('[inert]')), 'the Now bar is not inert').toBe(false);
	await expect(nowbar.locator('button').first()).toBeEnabled();
	const tabs = page.locator('[data-region="nav"] a');
	await expect(tabs).toHaveCount(3);
	for (const tab of await tabs.all()) await expect(tab).toBeInViewport({ ratio: 1 });
	await page.locator('[data-region="nav"] a[href="/playlists"]').click();
	await expect(page).toHaveURL(/\/playlists$/);
});

test('S-04-AT-03: loading adds no history entry', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.goto('/?at=theo&state=loading', { waitUntil: 'commit' });
	await expect(page.locator('[data-loading="shelf"]').first()).toBeVisible({ timeout: 5_000 });
	const before = await page.evaluate(() => [history.length, location.href]);
	// Past the 300 ms gate and into the slow line's 5 s, the page still loading.
	await page.waitForTimeout(6_000);
	await expect(page.locator('[data-loading="shelf"]').first()).toBeVisible();
	expect(await page.evaluate(() => [history.length, location.href])).toEqual(before);
});

// The row-list half is the My playlists probe (probe/s04-page.spec.ts).
test("S-04-AT-08: Discover, its lists 2 s late: the shelves take the skeleton shelves' place with CLS < 0.01", async ({
	world
}) => {
	const page = await world.openPhone('Sam');
	await page.addInitScript(() => {
		const w = window as unknown as { __cls: number };
		w.__cls = 0;
		new PerformanceObserver((list) => {
			for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[])
				if (!e.hadRecentInput) w.__cls += e.value;
		}).observe({ type: 'layout-shift', buffered: true });
	});
	const cls = () => page.evaluate(() => (window as unknown as { __cls: number }).__cls);
	await page.goto('/?at=theo&state=late', { waitUntil: 'commit' });
	const skeleton = page.locator('[data-region="discover"] [data-loading]');
	await expect(skeleton.first()).toBeVisible({ timeout: 5_000 });
	// Only the swap counts: the Now bar settles as the room's snapshot lands, before the lists do.
	await page.waitForTimeout(700);
	const before = await cls();
	// The swap is still to come, so it falls after `before`.
	await expect(skeleton.first()).toBeVisible();
	await expect(skeleton).toHaveCount(0, { timeout: 10_000 });
	await expect(page.locator('[data-region="discover"] [data-shelf]').first()).toBeVisible();
	await page.waitForTimeout(500);
	expect((await cls()) - before).toBeLessThan(0.01);
});

for (const [path, shape] of PAGES)
	test(`S-04-AT-02: ${path}?state=loading shows its ${shape} skeleton and passes quality() at four widths × 100 and 130 %`, async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		// Leave `/` first: its socket hears the loading room and re-fetches, a GET the room holds, which the navigation
		// then aborts, so its "Failed to fetch" is the old page's error, not this one's.
		await page.goto('about:blank');
		await watchQuality(page);
		// A held streamed page never finishes its document, so its `load` never fires: wait for the answer only.
		await page.goto(`${path}?at=theo&state=loading`, { waitUntil: 'commit' });
		const loading = page.locator('[data-loading]').first();
		await expect(loading).toBeVisible({ timeout: 5_000 });
		await expect(loading).toHaveAttribute('data-loading', shape);
		// Tab never lands on a skeleton (AT-06).
		await expect(page.locator('[data-loading] [tabindex]:not([tabindex="-1"])')).toHaveCount(0);
		for (const [width, height] of SIZES)
			for (const big of [false, true]) {
				await atSize(page, width, height, big);
				// "Encore!" is the peak phase's name (OD-20), on the theo moment's phase sign at every width.
				const opts = { encoreAllowed: width >= 1024 ? ['Encore'] : ['Encore!'] };
				expect(await quality(page, opts), `${path} at ${width} × ${big ? 130 : 100} %`).toEqual([]);
			}
	});
