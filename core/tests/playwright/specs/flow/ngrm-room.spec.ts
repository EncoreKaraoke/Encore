// ENC-NGRM-001 on a real build: the Room tab's hero B, Surprise me and the shelves on the 3.5 rail (AT-RM-01 to
// AT-RM-03), with a drift baseline at 390 and 360. Flow 02 (02-discover.spec.ts) keeps the shelves' other paths.
import type { Page } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker, type FakeWorker } from '../../world/workers';
import { en } from '$lib/copy/en';

const SHELF = '[data-shelf="ready-tonight"]';
const d = en.discover;

/** Sam joined and four songs made (Surprise me needs three, Another a fourth), then the Room tab at 390. */
async function room(world: World): Promise<{ worker: FakeWorker; sam: Page; titles: string[] }> {
	const worker = await startFakeWorker(world);
	const sam = await world.openPhone('Sam');
	const titles: string[] = [];
	for (const q of ['caroline', 'prayer', 'bohemian', 'believin']) titles.push(await readySong(world, sam, q));
	await sam.setViewportSize({ width: 390, height: 844 });
	await sam.goto('/');
	await expectScreen(sam, 'G-05');
	await expect(sam.locator(SHELF)).toBeVisible({ timeout: 15_000 });
	return { worker, sam, titles };
}

test('AT-RM-01: the hero has the greeting, the phase and head count, then Surprise me, then the shelves; no TV card', async ({
	world
}) => {
	test.setTimeout(180_000);
	const { worker, sam } = await room(world);
	const hero = sam.locator('[data-region="room-hero"]');
	await expect(hero.getByRole('heading', { level: 1 })).toHaveText(`${d.titleLead}, Sam?`);
	await expect(hero.getByRole('link', { name: en.room.hub.title })).toBeVisible();
	await expect(hero.getByRole('link', { name: en.nav.profile })).toBeVisible();
	await expect(hero.locator('[data-region="discover-status"]')).toHaveText(/^(Open|Encore!|Last call)\u00a0· 1 here$/);
	await expect(hero.getByRole('button', { name: d.surpriseLabel })).toBeVisible();
	// Search is a tab: the Room tab has no search door of its own.
	await expect(sam.locator('[data-region="discover-pin"]')).toHaveCount(0);
	// In that order down the page, and no "On the TV now" card (NG-036).
	const top = async (sel: string) => (await sam.locator(sel).first().boundingBox())!.y;
	expect(await top('[data-region="room-hero"] h1')).toBeLessThan(await top('[data-region="room-surprise"]'));
	expect(await top('[data-region="room-surprise"]')).toBeLessThan(await top('[data-shelf]'));
	await expect(sam.getByText(/on the TV now/i)).toHaveCount(0);
	// The shelf is the next-gen rail, its tiles with the corner ＋.
	await expect(sam.locator(`${SHELF} .enc-rail [data-song-card="tile"]`)).toHaveCount(4);
	await worker.stop();
});

test.describe('the party not started', () => {
	// So the added song waits in the line: started, Sam alone is up at once and You're up opens over the page.
	test.use({ startParty: false });
	test('AT-RM-02: a tile’s corner ＋ adds the song, and the tile then shows it is in the line', async ({ world }) => {
		test.setTimeout(180_000);
		const { worker, sam, titles } = await room(world);
		const card = sam.locator(`${SHELF} [data-song-card="tile"]`, { hasText: titles[1]! });
		await card.getByRole('button', { name: /^Add / }).click();
		await expect(card.getByRole('button', { name: /is in your songs$/ })).toBeVisible({ timeout: 10_000 });
		await worker.stop();
	});

	test('AT-RM-03: Surprise me opens the Surprise page with Add and Another', async ({ world }) => {
		test.setTimeout(180_000);
		const { worker, sam } = await room(world);
		await sam.locator('[data-region="room-surprise"]').click();
		await expectScreen(sam, 'G-11');
		const surprise = sam.locator('[data-region="surprise"]');
		await expect(surprise.getByRole('button', { name: en.song.addLabel })).toBeVisible();
		await expect(surprise.getByRole('button', { name: en.surprise.another })).toBeVisible();
		await worker.stop();
	});
});

for (const [w, h] of [
	[390, 844],
	[360, 780]
] as const)
	test(`ENC-NGRM-001: the Room tab at ${w} px matches its baseline with nothing past the screen`, async ({ world }) => {
		test.setTimeout(180_000);
		const { worker, sam } = await room(world);
		await sam.emulateMedia({ reducedMotion: 'reduce' });
		await sam.setViewportSize({ width: w, height: h });
		await expect(sam.locator('[data-region="discover-status"]')).toContainText('here');
		const fits = await sam.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
		expect(fits, 'nothing runs past the screen').toBe(true);
		await expect(sam).toHaveScreenshot(`room-${w}.png`, {
			animations: 'disabled',
			// The art's colour comes from the song's id, new each run.
			mask: [sam.locator('[data-region="nowbar"]'), sam.locator('[data-shelf] .art')]
		});
		await worker.stop();
	});
