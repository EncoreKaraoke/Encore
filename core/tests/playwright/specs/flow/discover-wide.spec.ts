// G-05 on the wide canvas, on an ENCORE_FIXTURES=1 build (the Discover probe's `?at=` shortcut): ENC-NGW-006's
// shelves, Surprise me and swap plate, and #6090's one title.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';

const SEARCH = '[data-region="top-band"]';
const YOURS = '[data-region="yours"]';
const bottomOf = async (page: Page, sel: string) => {
	const box = (await page.locator(sel).first().boundingBox())!;
	return box.y + box.height;
};
const topOf = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!.y;

// AT-W-20: a shelf is a rail of 3.5 tiles of the centre column, 4.5 from 34rem and 5.5 from 46rem of it, the half tile
// cut at the column's edge; Yours is one row under the search row. 1440 is the widest column the canvas sets.
for (const [w, h, n] of [
	[820, 1180, 3.5],
	[1180, 820, 4.5],
	[1440, 900, 5.5]
] as const)
	test(`AT-W-20 at ${w} × ${h}: shelves show ${n} tiles of the column, and Yours sits under the search row`, async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.setViewportSize({ width: w, height: h });
		await page.goto('/?at=arrive&state=joined');
		const rail = page.locator('[data-shelf] [data-rail]').first();
		await expect(rail).toBeVisible({ timeout: 15_000 });
		const shown = await rail.evaluate((ul) => {
			const box = ul.getBoundingClientRect();
			const lis = [...ul.children].map((li) => li.getBoundingClientRect());
			const gap = lis[1]!.left - lis[0]!.right;
			const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
			return { n: (box.width + gap) / (lis[0]!.width + gap), col: box.width / rem, right: box.right };
		});
		expect(shown.n, `tiles across a ${shown.col.toFixed(1)}rem column`).toBeCloseTo(n, 1);
		const col = (await page.locator('[data-region="discover"] .bd').boundingBox())!;
		expect(shown.right).toBeLessThanOrEqual(col.x + col.width);
		expect(await topOf(page, YOURS)).toBeGreaterThanOrEqual(await bottomOf(page, SEARCH));
		expect(await topOf(page, '[data-shelf]')).toBeGreaterThan(await bottomOf(page, YOURS));
	});

// AT-W-21: Surprise me's pick shows in place under the search row with Another one and Queue it, no sheet; Queue it
// adds it and the pick goes. The swap plate sits there too.
test('AT-W-21: Surprise me picks in place under the search row; Queue it adds it', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 1180, height: 820 });
	await page.goto('/?at=arrive&state=joined');
	await expect(page.locator('[data-shelf]').first()).toBeVisible({ timeout: 15_000 });
	await page.locator(SEARCH).getByRole('link', { name: 'Surprise me' }).click();
	const pick = page.locator('[data-region="surprise"]');
	await expect(pick.locator('[data-song-meta]')).toBeVisible();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	expect(await topOf(page, '[data-region="surprise"]')).toBeGreaterThanOrEqual(await bottomOf(page, SEARCH));
	expect(await topOf(page, YOURS)).toBeGreaterThan(await bottomOf(page, '[data-region="surprise"]'));
	const first = await pick.locator('[data-song-meta]').textContent();
	await pick.getByRole('button', { name: 'Another one' }).click();
	await expect(pick.locator('[data-song-meta]')).not.toHaveText(first ?? '');
	await pick.getByRole('button', { name: 'Queue it' }).click();
	await expect(pick).toHaveCount(0);
	await expect.poll(() => new URL(page.url()).pathname).toBe('/');
	await expect(page.locator('[data-sonner-toast]').first()).toBeVisible();
});

// The pick in place against a committed baseline (r6 `spot-surprise`): a fixed `?seed=` holds its song.
test('AT-W-21: the pick in place at 1180 × 820 matches its baseline', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 1180, height: 820 });
	await page.goto('/surprise?at=arrive&state=joined&seed=7');
	const pick = page.locator('[data-region="surprise"]');
	await expect(pick.locator('[data-song-meta]')).toBeVisible({ timeout: 15_000 });
	await expect(page.locator('[data-shelf]').first()).toBeVisible();
	await expect(page).toHaveScreenshot('surprise-in-place-1180x820.png', { animations: 'disabled' });
});

test('AT-W-21: the swap plate sits under the search row, above Yours', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 1180, height: 820 });
	// G-21's Swap flow, as its parity pair starts it: Mine's Valerie, ⋯ › Swap song, then Discover with its plate.
	await page.goto('/line?at=arrive&view=mine&state=joined,mine-seed');
	await page.locator('button[aria-label^="More for Valerie"]').first().click({ timeout: 15_000 });
	await page.getByRole('menuitem', { name: /^Swap (song|for another song)$/ }).click();
	const plate = '[data-region="swap-plate"]';
	await expect(page.locator(plate)).toBeVisible();
	expect(await topOf(page, plate)).toBeGreaterThanOrEqual(await bottomOf(page, SEARCH));
	expect(await topOf(page, YOURS)).toBeGreaterThan(await bottomOf(page, plate));
});

// ENC-NGW-006 (r6 `spot-shelf`): See all is a centre page. Under Back and the title: "Shelf", its count and Search,
// then one column of rows; the top band gives way.
test('#6043: See all is a centre page with Shelf, its count and Search, then one column of rows', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 1180, height: 820 });
	await page.goto('/?at=arrive&state=joined');
	await page.locator('[data-shelf="room-loves"]').getByRole('link', { name: 'See all' }).click({ timeout: 15_000 });
	await expect(page).toHaveURL(/\/browse\/room/);
	const hero = page.locator('[data-region="list-hero"]');
	await expect(hero).toContainText('Shelf');
	await expect(hero).toContainText(/\d+ songs?/);
	await expect(page.locator(SEARCH)).toHaveCount(0);
	await expect(page.locator('[data-region="list-actions"]').getByRole('link', { name: 'Search' })).toBeVisible();
	const xs = await page
		.locator('[data-region="browse-list"] > li')
		.evaluateAll((lis) => lis.map((li) => Math.round(li.getBoundingClientRect().x)));
	expect(xs.length).toBeGreaterThan(1);
	expect(new Set(xs).size, 'one column').toBe(1);
});

// ENC-NGW-006 (r6 `spot-list-crate`): a crate is a centre page too, its by line "Crate · from Alex" with Edit crate's
// place, its count, and Add a random one, which adds one of its ready songs.
test('#6043: a crate is a centre page; Add a random one adds one of its songs', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.setViewportSize({ width: 1180, height: 820 });
	await page.goto('/crates/belters?at=arrive&state=joined');
	const hero = page.locator('[data-region="list-hero"]');
	await expect(hero.locator('[data-region="crate-by"]')).toHaveText('Crate · from Alex', { timeout: 15_000 });
	await expect(hero).toContainText(/\d+ songs?/);
	await expect(page.locator('[data-centre-page]')).toBeVisible();
	await expect(page.locator(SEARCH)).toHaveCount(0);
	await page.locator('[data-region="list-actions"]').getByRole('button', { name: 'Add a random one' }).click();
	await expect(page.locator('[data-sonner-toast]').first()).toBeVisible();
});

// ENC-NGW-006 (r6 `spot-shelf`, `spot-list-crate`): on the canvas, See all's and a crate's songs are flat rows with
// ⋯, the phone's, edge to edge of the column; ⋯ opens the row menu, and Add puts the song in the line.
for (const path of ['/browse/tonight?at=arrive&state=joined', '/crates/belters?at=arrive&state=joined'])
	test(`#6043: ${path.split('?')[0]}'s songs are flat rows with ⋯ on the canvas`, async ({ world }) => {
		const page = await world.openPhone('Sam');
		await page.setViewportSize({ width: 1180, height: 820 });
		await page.goto(path);
		const rows = page.locator('[data-region="browse-list"] [data-song-row]');
		await expect(rows.first()).toBeVisible({ timeout: 15_000 });
		await expect(page.locator('[data-region="browse-list"] [data-song-card]')).toHaveCount(0);
		const list = (await page.locator('[data-region="browse-list"]').boundingBox())!;
		const hero = (await page.locator('[data-region="list-hero"]').boundingBox())!;
		expect(Math.round(list.x), 'the rows start at the column edge').toBe(Math.round(hero.x));
		await rows
			.first()
			.getByRole('button', { name: /^More for / })
			.click();
		await expect(page.getByRole('menuitem', { name: 'Save' })).toBeVisible();
		await page.keyboard.press('Escape');
		await rows.getByRole('button', { name: /^Add / }).first().press('Enter');
		await expect(page.locator('[data-sonner-toast]').first()).toBeVisible();
	});

// The two centre pages against committed baselines at r6's sizes.
for (const [name, path] of [
	// Sung tonight, as r6's: "Newest first" leads its count.
	['list-shelf', '/browse/tonight?at=arrive&state=joined'],
	['list-crate', '/crates/belters?at=arrive&state=joined']
] as const)
	test(`#6043: ${name} matches its baselines at 1180 × 820 and 820 × 1180`, async ({ world }) => {
		const page = await world.openPhone('Sam');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		for (const [w, h] of [
			[1180, 820],
			[820, 1180]
		] as const) {
			await page.setViewportSize({ width: w, height: h });
			await page.goto(path);
			await expect(page.locator('[data-region="browse-list"] > li').first()).toBeVisible({ timeout: 15_000 });
			await expect(page).toHaveScreenshot(`${name}-${w}x${h}.png`, { animations: 'disabled' });
		}
	});

// #6090 (ENC-NGW-006): the top band asks "What'll you sing, Sam?" and holds Surprise me, so Discover's own title row
// gives way on the canvas, from 600 px (AT-W-35). The h1 stays, out of sight, for screen readers and focus.
for (const width of [600, 1280]) {
	test(`#6090 at ${width}: one title and one Surprise me, the top band's`, async ({ world }) => {
		const page = await world.openPhone('Sam');
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/?at=arrive&state=joined');
		await expect(page.locator('[data-shelf]').first()).toBeVisible({ timeout: 15_000 });
		await expect(page.getByRole('link', { name: 'Surprise me' })).toHaveCount(1);
		await expect(page.getByRole('button', { name: 'No idea? Surprise me' })).toHaveCount(0);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('What’ll you sing, Sam?');
		await expect(page.locator('[data-region="discover-title"]')).toHaveCSS('clip-path', 'inset(50%)');
		// #6090 (AT-W-35, NG-068): 600 is the canvas, so the page takes the canvas's edges, not the phone's `base` gutter:
		// the shelves start where the search row does (r6 `spot-rest`, ENC-NGW-006), at every canvas width.
		const field = (await page.locator('[data-region="search-bar"]').boundingBox())!;
		const shelf = (await page.locator('[data-shelf] h2').first().boundingBox())!;
		expect(Math.abs(shelf.x - field.x), 'the shelf heading against the search row').toBeLessThan(2);
	});
}
