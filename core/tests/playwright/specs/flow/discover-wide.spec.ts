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
