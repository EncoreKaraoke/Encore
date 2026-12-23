// G-05 wide on an ENCORE_FIXTURES=1 build (the Discover probe's `?at=` shortcut): at 1280 and 1440 the status line is
// gone (R2-01, the strip says who sings), each shelf is one row of tiles, and no song shows twice on the page.
import { test, expect } from '../../world/flow-room';

for (const width of [1280, 1440]) {
	test(`G-05-AT-11 (wide), AT-18 at ${width}: no status line; one row per shelf; a song shows once`, async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.setViewportSize({ width, height: 800 });
		await page.goto('/?at=arrive&state=joined');
		const shelves = page.locator('[data-shelf]');
		await expect(shelves.first()).toBeVisible({ timeout: 15_000 });
		await expect(page.locator('[data-region="discover-head"] .status')).toBeHidden();

		const grids = await shelves.evaluateAll((els) =>
			els.map((el) => {
				const tiles = [...el.querySelectorAll<HTMLElement>('ul[data-layout="grid-one-row"] > li:not([hidden])')];
				return {
					shelf: el.getAttribute('data-shelf'),
					tops: [...new Set(tiles.map((li) => li.offsetTop))],
					ids: tiles.map((li) => li.querySelector('[data-song-id]')?.getAttribute('data-song-id') ?? '')
				};
			})
		);
		const songShelves = grids.filter((g) => g.ids.length > 0);
		expect(songShelves.length, 'shelves of songs').toBeGreaterThan(0);
		for (const g of songShelves) expect(g.tops, `${g.shelf}: one row`).toHaveLength(1);
		const ids = songShelves.flatMap((g) => g.ids);
		expect(new Set(ids).size, 'no song twice').toBe(ids.length);
	});
}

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
		// #6090 (AT-W-35, NG-068): 600 is the canvas, so the page takes the tablet gutter (`xl`), not the phone's `base`.
		if (width === 600) {
			const pad = await page.locator('[data-region="discover"] .bd').evaluate((el) => {
				const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
				return parseFloat(getComputedStyle(el).paddingLeft) / rem;
			});
			expect(pad, 'the gutter in rem').toBeCloseTo(1.4, 1);
		}
	});
}
