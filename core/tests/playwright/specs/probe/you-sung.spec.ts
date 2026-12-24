// ENC-NGYOU-003 (F-32, NG-044): Sung before at /you/sung, from G-29's row and the canvas's Yours row, on a real
// build. A fresh room has no ended night, so `GET /api/me/songs` and `/api/me/stats` answer through routes.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import type { MeSongs, MeStats } from '$lib/contract/nights';

const SUNG = '[data-screen="NG-044-sung"]';
const ROWS = `${SUNG} [data-region="songs"] > li`;
const shotDir = process.env.PLAYLIST_SHOTS;

const song = (id: string, title: string, artist: string) => ({
	id,
	title,
	artist,
	durationSec: 231,
	state: 'ready' as const,
	duet: false,
	hasGuide: true,
	signColour: 'pink' as const
});
const SONGS: MeSongs = {
	songs: [
		{ song: song('dq', 'Dancing Queen', 'ABBA'), lastSungAt: 3, keyShift: -1, guideLevel: 0.5 },
		{ song: song('val', 'Valerie', 'Amy Winehouse'), lastSungAt: 2, keyShift: 0, guideLevel: 0 },
		{ song: song('afr', 'Africa', 'Toto'), lastSungAt: 1, keyShift: 2, guideLevel: null }
	]
};
const STATS: MeStats = { songs: 23, nights: 6, cheers: 214 };
const json = (data: unknown) => ({ contentType: 'application/json', body: JSON.stringify({ ok: true, data }) });

async function stub(page: Page, songs: MeSongs | null = SONGS): Promise<void> {
	await page.route('**/api/me/songs', (r) =>
		songs
			? r.fulfill(json(songs))
			: r.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"code":"internal"}' })
	);
	await page.route('**/api/me/stats', (r) => r.fulfill(json(STATS)));
}

test('F-32: Sung before lists the latest first, each with its key and guide, and opens from You', async ({ world }) => {
	const page = await world.openPhone('Jo');
	await stub(page);
	await page.goto('/you');
	await page.getByRole('link', { name: new RegExp(`^${en.search.sungBefore}`) }).click();
	await expect(page).toHaveURL(/\/you\/sung$/);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(en.search.sungBefore);
	await expect(page.locator(`${ROWS} .tx > span:first-child`)).toHaveText(['Dancing Queen', 'Valerie', 'Africa']);
	// A song that follows the room's guide says no guide of its own.
	await expect(page.locator(ROWS)).toContainText([
		'ABBA · key −1 · guide Low',
		'Amy Winehouse · key 0 · guide Off',
		'Toto · key +2'
	]);
	await expect(page.locator(ROWS).nth(2)).not.toContainText('guide');
	if (shotDir) await page.screenshot({ path: `${shotDir}/sung-390.png` });

	// The ⋯: Add, Save and Sing with someone (the songs are stubs, so nothing is sent).
	await page.locator(ROWS).first().getByRole('button', { name: en.search.row.menu }).click();
	await expect(page.getByRole('menuitem')).toHaveText([
		new RegExp(`${en.search.row.add}$`),
		new RegExp(`${en.turn.yours.save}$`),
		new RegExp(`${en.duet.who.label}$`)
	]);
	await page.keyboard.press('Escape');

	await page.getByRole('button', { name: en.nav.back }).click();
	await expect(page).toHaveURL(/\/you$/);
});

test('F-32: a failed read says so with Try again, and none sung shows the empty line', async ({ world }) => {
	const page = await world.openPhone('Lu');
	await stub(page, null);
	await page.goto('/you/sung');
	await expect(page.locator(SUNG).getByRole('alert')).toContainText(en.state.someDidntLoad);
	await page.unroute('**/api/me/songs');
	await page.route('**/api/me/songs', (r) => r.fulfill(json({ songs: [] })));
	await page.getByRole('button', { name: en.state.tryAgain }).click();
	await expect(page.locator(`${SUNG} [data-region="songs"]`)).toHaveText(en.you.sung.empty);
});

test('wide: Yours has Sung before and Your nights with their counts; Sung before is a centre page', async ({
	world
}) => {
	const page = await world.openPhone('Mo');
	await stub(page);
	await page.setViewportSize({ width: 1180, height: 820 });
	await page.goto('/');
	const yours = page.locator('[data-region="yours"]');
	await expect(yours.getByRole('link')).toHaveText([
		new RegExp(en.nav.playlists),
		new RegExp(`${en.search.sungBefore} 23$`),
		new RegExp(`${en.you.nights.title} 6$`)
	]);
	if (shotDir) await page.screenshot({ path: `${shotDir}/sung-doors-1180.png` });
	await yours.getByRole('link', { name: new RegExp(en.search.sungBefore) }).click();
	await expect(page).toHaveURL(/\/you\/sung$/);
	await expect(page.locator('.enc-canvas [data-region="push-page"] h1')).toHaveText(en.search.sungBefore);
	await expect(page.locator(ROWS)).toHaveCount(3);
	if (shotDir) await page.screenshot({ path: `${shotDir}/sung-1180.png` });
	await page.getByRole('button', { name: en.nav.back }).click();
	await expect(page).toHaveURL(/:\d+\/$/);
});
