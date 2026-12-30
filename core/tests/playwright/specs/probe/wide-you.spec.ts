// ENC-NGW-010 (wide.md, Centre pages; AT-W-28): Profile's identity row with its stats line, and the playlist pages
// as centre pages on the canvas (spot-playlist, spot-playlist-name, spot-playlist-edit, spot-playlist-menu). On a real
// build, previewed.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import type { MeStats } from '$lib/contract/nights';

const CANVAS = { width: 1180, height: 820 };
const p = en.playlist;
const json = (data: unknown) => ({ contentType: 'application/json', body: JSON.stringify({ ok: true, data }) });

/** A playlist of `name` with three demo songs in it. */
async function listOf(world: World, page: Page, name: string) {
	const made = await page.request.post('/api/me/playlists', { data: { name } });
	const { id } = ((await made.json()) as { data: { id: string } }).data;
	for (const q of ['believin', 'caroline', 'bohemian']) {
		const s = await world.awaitDemoTrack(q);
		await page.request.put(`/api/me/playlists/${id}/items`, {
			data: { op: 'add', songId: s.id },
			headers: { 'idempotency-key': crypto.randomUUID() }
		});
	}
	return id;
}

test.describe('previewed', () => {
	test('AT-W-28: Profile on the canvas reads "23 sung · 6 nights" under the name; with nothing sung, no line', async ({
		world
	}) => {
		const page = await world.openPhone('Jo');
		let stats: MeStats = { songs: 23, nights: 6, cheers: 214 };
		await page.route('**/api/me/stats', (r) => r.fulfill(json(stats)));
		await page.setViewportSize(CANVAS);
		await page.goto('/profile');
		const line = page.locator('[data-region="profile-stats"]');
		await expect(line).toHaveText('23 sung · 6 nights');
		stats = { songs: 0, nights: 0, cheers: 0 };
		const read = page.waitForResponse('**/api/me/stats');
		await page.reload();
		await read;
		await expect(page.locator('.enc-canvas')).toBeVisible();
		await expect(line).toHaveCount(0);
	});

	test('New playlist is a centre page: Create takes its entry for the list, Back is Playlists', async ({ world }) => {
		const page = await world.openPhone('Bo');
		await page.setViewportSize(CANVAS);
		await page.goto('/playlists');
		await expect(page.locator('.enc-canvas')).toBeVisible();
		await page.getByRole('button', { name: p.list.new }).click();
		await expect(page).toHaveURL(/\/playlists\/new$/);
		const form = page.locator('[data-region="name-page"]');
		await expect(form).toBeVisible();
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(page.getByRole('heading', { level: 1, name: p.list.new })).toBeVisible();
		await form.getByRole('button', { name: 'Warm-ups' }).click();
		await form.getByRole('button', { name: p.name.create }).click();
		await expect(page).toHaveURL(/\/playlists\/(?!new)[^/]+$/);
		// The name is the head's title, between Back and ⋯ (spot-playlist).
		await expect(page.locator('[data-region="page-header"] h1')).toHaveText('Warm-ups');
		await page.goBack();
		await expect(page).toHaveURL(/\/playlists$/);
		await expect(page.getByRole('link', { name: 'Warm-ups, 0 songs' })).toBeVisible();
	});

	test('Rename from Playlist options is a centre page; Save name lands on the list with the new name', async ({
		world
	}) => {
		const page = await world.openPhone('Cy');
		const id = await listOf(world, page, 'Warm-ups');
		await page.setViewportSize(CANVAS);
		await page.goto(`/playlists/${id}`);
		await page.locator('[data-region="page-header"] [data-more]').click();
		await expect(page).toHaveURL(new RegExp(`/playlists/${id}/options$`));
		await page.getByRole('button', { name: p.page.rename }).click();
		await expect(page).toHaveURL(new RegExp(`/playlists/${id}/rename$`));
		const field = page.locator('[data-region="name-page"]').getByRole('textbox');
		await expect(field).toHaveValue('Warm-ups');
		await field.fill('Big nights');
		await page.getByRole('button', { name: p.name.saveName }).click();
		// #6047: Rename went over the list, not over Options, so Save lands on the list.
		await expect(page).toHaveURL(new RegExp(`/playlists/${id}$`));
		await expect(page.locator('[data-region="page-header"] h1')).toHaveText('Big nights');
	});

	test('a playlist on the canvas: no swipe peek; Edit order is titled so, and its Back leaves the mode', async ({
		world
	}) => {
		const page = await world.openPhone('Di');
		const id = await listOf(world, page, 'Warm-ups');
		await page.setViewportSize(CANVAS);
		await page.goto(`/playlists/${id}`);
		const first = page.locator('[data-region="songs"] li').first();
		await expect(first).toBeVisible();
		// The phone's peek slides the first row out after a beat; on the canvas it stays put (spot-playlist).
		const box = await first.locator('.open').first().boundingBox();
		await page.waitForTimeout(2500);
		expect(await first.locator('.open').first().boundingBox()).toEqual(box);

		await page.locator('[data-region="page-header"] [data-more]').click();
		await page.getByRole('button', { name: p.page.editOrder }).click();
		await expect(page).toHaveURL(/\?edit/);
		await expect(page.locator('[data-region="page-header"] h1')).toHaveText(p.page.editOrder);
		await expect(page.getByRole('heading', { level: 2, name: 'Warm-ups' })).toBeVisible();
		await page.locator('[data-region="page-header"] [data-done]').click();
		await expect(page).not.toHaveURL(/\?edit/);
		await expect(page.locator('[data-region="page-header"] h1')).toHaveText('Warm-ups');
	});
});
