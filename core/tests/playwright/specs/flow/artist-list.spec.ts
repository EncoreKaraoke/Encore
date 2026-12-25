// ENC-NGSR-005 (search.md `list-artist`): the Song page's Go to the artist pushes that artist's songs in Search, ready
// ones first. Three made songs are ABBA's, Song 1 of them not made yet, and one is Queen's.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import { openNowFromBanner } from '../../world/actors';

test.use({ madeSongs: 4, madeArtists: ['ABBA', 'ABBA', 'ABBA', 'Queen'], madeUnready: [1] });

const PAGE = '[data-region="push-page"]';
const LIST = '[data-region="artist-list"]';

async function artistList(world: World, w = 390, h = 844): Promise<Page> {
	const sam = await world.openPhone('Sam');
	await sam.emulateMedia({ reducedMotion: 'reduce' });
	await sam.setViewportSize({ width: w, height: h });
	await sam.goto('/search/song/01MADE00000000');
	// The wire's title is the upload's, "ABBA - Song 0".
	await expect(sam.locator(PAGE).getByRole('heading', { level: 1 })).toHaveText(/Song 0$/);
	await sam.getByRole('button', { name: en.song.page.artist('ABBA') }).click();
	await expect(sam).toHaveURL(/\/search\/artist\/ABBA$/);
	await expect(sam.locator(PAGE).getByRole('heading', { level: 1 })).toHaveText('ABBA');
	return sam;
}

test('AT-SR-11: Go to the artist pushes their songs, ready ones first, and adds a random one', async ({ world }) => {
	test.setTimeout(120_000);
	const sam = await artistList(world);
	const p = sam.locator(PAGE);
	await expect(p.getByText(en.song.artistList.count(3, 2))).toBeVisible();
	await expect(p.locator(`${LIST} > li`)).toHaveCount(3);
	await expect(p.locator(`${LIST} > li`).nth(0)).toContainText('Song 0');
	await expect(p.locator(`${LIST} > li`).nth(1)).toContainText('Song 2');
	await expect(p.locator(`${LIST} > li`).nth(2)).toContainText('Song 1');
	// Back is the Song page it came from.
	await sam.getByRole('button', { name: en.nav.back }).click();
	await expect(sam).toHaveURL(/\/search\/song\/01MADE00000000$/);
	await sam.goForward();
	// Sam is alone in the line, so the random ready one is Sam's turn at once: the You're up banner opens Now on it.
	await p.getByRole('button', { name: en.song.artistList.random }).click();
	await openNowFromBanner(sam, { timeout: 10_000 });
	await expect(sam.locator('[data-now-turn]')).toHaveAttribute('data-now-turn', 'up', { timeout: 10_000 });
	await expect(sam.locator('[data-region="your-song"]')).toContainText(/ABBA - Song [02]/);
});

// Committed baselines, checked against search.md's `list-artist` shots (390 and 360) in the PR that adds them.
for (const [w, h] of [
	[390, 844],
	[360, 780]
] as const)
	test(`ENC-NGSR-005: the artist list at ${w}`, async ({ world }) => {
		test.setTimeout(120_000);
		const sam = await artistList(world, w, h);
		await expect(sam.locator(LIST).locator('li')).toHaveCount(3);
		await sam.addStyleTag({ content: '[data-region="nowbar"]{visibility:hidden!important}' });
		await expect(sam).toHaveScreenshot(`artist-list-${w}.png`, { fullPage: true, animations: 'disabled' });
	});
