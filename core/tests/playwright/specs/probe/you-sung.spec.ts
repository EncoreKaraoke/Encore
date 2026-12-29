// ENC-NGYOU-003 (F-32, NG-044): Sung before at /you/sung, from G-29's row and the canvas's Yours row, on a real
// build. A fresh room has no ended night, so `GET /api/me/songs` and `/api/me/stats` answer through routes. A row
// pushes its song's page (ENC-NGBE-004), where Key and Guide save through `PUT …/prefs` (AT-BE-05).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import type { MeSongs, MeStats, SongPrefs } from '$lib/contract/nights';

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
		{ song: song('dq', 'Dancing Queen', 'ABBA'), lastSungAt: 3, timesSung: 3, keyShift: -1, guideLevel: 0.5 },
		{ song: song('val', 'Valerie', 'Amy Winehouse'), lastSungAt: 2, timesSung: 1, keyShift: 0, guideLevel: 0 },
		{ song: song('afr', 'Africa', 'Toto'), lastSungAt: 1, timesSung: 1, keyShift: 2, guideLevel: null }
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

	// The ⋯: Add, Save, Sing with someone and Report a problem (the songs are stubs, so nothing is sent).
	await page.locator(ROWS).first().getByRole('button', { name: en.search.row.menu }).click();
	await expect(page.getByRole('menuitem')).toHaveText([
		new RegExp(`${en.search.row.add}$`),
		new RegExp(`${en.turn.yours.save}$`),
		new RegExp(`${en.duet.who.label}$`),
		new RegExp(`${en.song.page.report}$`)
	]);
	await page.keyboard.press('Escape');

	await page.getByRole('button', { name: en.nav.back }).click();
	await expect(page).toHaveURL(/\/you$/);
});

/** A stub that keeps what `PUT …/prefs` saves, so the list reads it back; `fail` refuses the saves. */
async function stubSaving(page: Page, fail = false): Promise<SongPrefs[]> {
	const songs: MeSongs = structuredClone(SONGS);
	const puts: SongPrefs[] = [];
	await stub(page, songs);
	await page.route('**/api/me/songs/*/prefs', (r) => {
		const body = r.request().postDataJSON() as SongPrefs;
		puts.push(body);
		if (fail)
			return r.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"code":"internal"}' });
		const id = decodeURIComponent(new URL(r.request().url()).pathname.split('/').at(-2)!);
		const entry = songs.songs.find((e) => e.song.id === id)!;
		Object.assign(entry, body);
		return r.fulfill(json(body));
	});
	return puts;
}

test('AT-BE-05: a song set to key +2 on its page reads "key +2" back on Sung before', async ({ world }) => {
	const page = await world.openPhone('Ari');
	const puts = await stubSaving(page);
	await page.goto('/you/sung');
	await page.locator(ROWS).first().locator('button.open').click();
	await expect(page).toHaveURL(/\/you\/sung\/dq$/);
	const song = page.locator('[data-screen="NG-044-song"]');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dancing Queen');
	await expect(song.locator('.meta p')).toContainText(en.you.sung.times('3:51', 3, '').trim());
	await expect(song.getByRole('heading', { name: en.you.sung.setting })).toBeVisible();
	for (let i = 0; i < 3; i++) await song.getByRole('button', { name: en.turn.key.up }).click();
	await expect.poll(() => puts.at(-1)).toEqual({ keyShift: 2, guideLevel: 0.5 });
	await expect(song.getByRole('button', { name: en.search.row.add })).toBeEnabled();
	if (shotDir) await page.screenshot({ path: `${shotDir}/song-390.png` });
	await page.getByRole('button', { name: en.nav.back }).click();
	await expect(page).toHaveURL(/\/you\/sung$/);
	await expect(page.locator(ROWS).first()).toContainText('ABBA · key +2 · guide Low');
});

test('you-song: a save that fails puts the key back and says so', async ({ world }) => {
	const page = await world.openPhone('Bo');
	const puts = await stubSaving(page, true);
	await page.goto('/you/sung/val');
	const song = page.locator('[data-screen="NG-044-song"]');
	await song.getByRole('button', { name: en.turn.key.up }).click();
	await expect.poll(() => puts.length).toBe(1);
	await expect(page.locator('[data-region="toast"]').getByText(en.state.couldntSaveShort)).toBeVisible();
	await expect(song.getByRole('group', { name: en.turn.sound.key })).toContainText('0');
	await page.goto('/you/sung/nope');
	await expect(page.getByText(en.you.sung.notSung)).toBeVisible();
});

test('you-song: a late answer to an older save is not what a later failure puts back', async ({ world }) => {
	const page = await world.openPhone('Cy');
	await stub(page, structuredClone(SONGS));
	let release = () => {};
	const held = new Promise<void>((r) => (release = r));
	let count = 0;
	let lateAnswered = false;
	await page.route('**/api/me/songs/*/prefs', async (r) => {
		const body = r.request().postDataJSON() as SongPrefs;
		const at = ++count;
		// The first save answers last; the third fails.
		if (at === 3)
			return r.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"code":"internal"}' });
		if (at === 1) await held;
		await r.fulfill(json(body));
		if (at === 1) lateAnswered = true;
	});
	await page.goto('/you/sung/val');
	const song = page.locator('[data-screen="NG-044-song"]');
	const key = song.getByRole('group', { name: en.turn.sound.key });
	const up = song.getByRole('button', { name: en.turn.key.up });
	await up.click();
	await up.click();
	await expect.poll(() => count).toBe(2);
	await expect(key).toContainText('+2');
	release();
	await expect.poll(() => lateAnswered).toBe(true);
	await up.click();
	await expect(page.locator('[data-region="toast"]').getByText(en.state.couldntSaveShort)).toBeVisible();
	await expect(key).toContainText('+2');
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

/** The CSS font family of the first match, to tell the body face from the sign face. */
const face = (page: Page, sel: string) =>
	page
		.locator(sel)
		.first()
		.evaluate((el) => getComputedStyle(el).fontFamily);

test('wide (spot-sung, spot-you-song): titles in the body face, rows under Back, the song page has no artist line', async ({
	world
}) => {
	const page = await world.openPhone('Lu');
	await stub(page);
	for (const [w, h] of [
		[1180, 820],
		[820, 1180]
	] as const) {
		await page.setViewportSize({ width: w, height: h });
		await page.goto('/you/sung');
		const head = '.enc-canvas [data-region="push-head"]';
		await expect(page.locator(`${head} h1`)).toHaveText(en.search.sungBefore);
		const body = await face(page, '.enc-canvas');
		expect(await face(page, `${head} h1`)).toBe(body);
		// The first row's art starts under Back, as r6 lines them up.
		const back = await page.locator(`${head} button`).first().boundingBox();
		const art = await page.locator(`${ROWS} .art[data-size="row"]`).first().boundingBox();
		expect(Math.abs(art!.x - back!.x)).toBeLessThanOrEqual(2);

		await page.locator(ROWS).first().locator('button.open').click();
		await expect(page).toHaveURL(/\/you\/sung\/dq$/);
		await expect(page.locator(`${head} h1`)).toHaveText('Dancing Queen');
		await expect(page.locator(head)).not.toContainText('ABBA');
		const song = '[data-screen="NG-044-song"]';
		expect(await face(page, `${head} h1`)).toBe(body);
		expect(await face(page, `${song} h2`)).toBe(body);
		await expect(page.locator(song).getByRole('button', { name: en.search.row.add })).toBeInViewport();
		if (shotDir) await page.screenshot({ path: `${shotDir}/you-song-${w}.png` });
	}
});
