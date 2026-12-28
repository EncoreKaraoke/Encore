// ENC-NGW-008 (wide.md §4 "Centre pages", r6 `spot-song`, `spot-artist`): on the canvas a Search result pushes the
// Song page as a centre page, the Line and the band still there, and Go to the artist pushes the artist's page, whose
// meta row is the Song page's with no banner (AT-W-25). Three made songs are ABBA's, Song 1 of them not made yet.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import { en } from '$lib/copy/en';

test.use({ madeSongs: 4, madeArtists: ['ABBA', 'ABBA', 'ABBA', 'Queen'], madeUnready: [1] });

const PAGE = '[data-region="push-page"]';
const CENTRE = '[data-centre-page]';
const SONG = '01MADE00000000';
const SIZES = [
	[1180, 820],
	[820, 1180]
] as const;

async function canvas(page: Page, w: number, h: number, path: string) {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: w, height: h });
	await page.goto(path);
	await expect(page.locator('[data-region="line-pane"]')).toBeVisible({ timeout: 15_000 });
}

test('F-22: a Search result pushes the Song page as a centre page; Back returns to Search', async ({ world }) => {
	test.setTimeout(120_000);
	const sam = await world.openPhone('Sam');
	await canvas(sam, 1180, 820, '/search?q=Song%200');
	// ENC-NGSR-002: Search's rows are flat song rows, not list items.
	const row = sam.locator('[data-group="ready"] [data-song-row]', { hasText: /Song 0/ }).first();
	await row.locator('button.open').click({ timeout: 15_000 });
	await expect(sam).toHaveURL(new RegExp(`/search/song/${SONG}$`));
	await expect(sam.locator(CENTRE).locator(PAGE).getByRole('heading', { level: 1 })).toHaveText(/Song 0$/);
	await expect(sam.locator('[data-region="song-sheet"]')).toHaveCount(0);
	// The title stands alone on the canvas; Go to the artist names them.
	await expect(sam.locator(`${PAGE} [data-region="push-head"] p`)).toHaveCount(0);
	await expect(sam.locator('[data-region="line-pane"]')).toBeVisible();
	await sam.getByRole('button', { name: en.nav.back }).click();
	await expect(sam).toHaveURL(/\/search\?q=Song(%20|\+)0$/);
});

for (const [w, h] of SIZES)
	test(`AT-W-25 at ${w}×${h}: the Song page, then the artist's page with the Song page's meta row and no banner`, async ({
		world
	}) => {
		test.setTimeout(120_000);
		const sam = await world.openPhone('Sam');
		await canvas(sam, w, h, `/search/song/${SONG}`);
		const p = sam.locator(CENTRE).locator(PAGE);
		await expect(p.getByRole('heading', { level: 1 })).toHaveText(/Song 0$/);
		await expect(p.locator('[data-region="song-page"]')).toBeVisible();
		// The art's colour follows the song's id, new each run.
		const shot = { animations: 'disabled' as const, mask: [p.locator('.art')] };
		await expect(sam).toHaveScreenshot(`song-${w}x${h}.png`, shot);

		await p.getByRole('button', { name: en.song.page.artist('ABBA') }).click();
		await expect(sam).toHaveURL(/\/search\/artist\/ABBA$/);
		await expect(p.getByRole('heading', { level: 1 })).toHaveText('ABBA');
		const meta = p.locator('[data-region="artist-meta"]');
		await expect(meta).toHaveText(en.song.artistList.count(3, 2));
		await expect(meta.locator(':scope > .art')).toBeVisible();
		// No banner: the head is the name alone, the count only in the meta row.
		await expect(p.locator('[data-region="push-head"] p')).toHaveCount(0);
		await expect(p.locator('[data-region="artist-list"] > li')).toHaveCount(3);
		await expect(sam).toHaveScreenshot(`artist-${w}x${h}.png`, shot);

		// A row pushes the Song page here too, not the sheet.
		await p.locator('[data-region="artist-list"] > li', { hasText: 'Song 2' }).locator('button.open').click();
		await expect(sam).toHaveURL(/\/search\/song\/[^/]+$/);
		await expect(p.getByRole('heading', { level: 1 })).toHaveText(/Song 2$/);
		await expect(sam.locator('[data-region="song-sheet"]')).toHaveCount(0);
	});
