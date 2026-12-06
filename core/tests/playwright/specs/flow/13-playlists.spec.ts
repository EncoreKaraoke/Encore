// ENC-QA-013 (#2041): flow 13, my playlists (flows/13-playlists.md), step by step on phone viewports, in a real room so
// every change runs on the server. Create and save: a song's sheet (G-10) → Save to playlist (G-15) → New playlist
// (G-14) → saved, with the tonight-or-kept line on My playlists (G-12). Use a playlist: My playlists empty, then a
// playlist (G-13) → Add one song, Add all (G-16), move, remove with Undo, Rename (G-14) and Delete (G-17).
// Where the flow and the screens differ, the screens win: a song is added from its row's ⋯ (Add to your songs).
import type { Page } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { ops, recordCmds } from './line-edit-room';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PHONE = { width: 390, height: 844 };
const TOAST = '[data-sonner-toast][data-removed="false"]';
const ROWS = '[data-region="songs"] [data-line-row]';
const G15_ROWS = '[data-screen="G-15"] [data-region="lists"] button';

/** A new playlist `name` holding the demo songs `qs`, made through the API; their song ids, in order. */
async function playlist(world: World, page: Page, name: string, qs: string[]) {
	const res = await page.request.post('/api/me/playlists', { data: { name } });
	const id = ((await res.json()) as { data: { id: string } }).data.id;
	const songIds: string[] = [];
	for (const q of qs) {
		const songId = (await world.awaitDemoTrack(q)).id;
		songIds.push(songId);
		const put = await page.request.put(`/api/me/playlists/${id}/items`, {
			data: { op: 'add', songId },
			headers: { 'idempotency-key': crypto.randomUUID() }
		});
		expect(put.ok()).toBe(true);
	}
	return songIds;
}

const order = (page: Page) => page.locator(`${ROWS} .open b`).allTextContents();

test('flow 13: a song worth keeping → Song sheet → Save to playlist → no lists yet → New playlist → Give it a name → Saved to Warm-ups → lasts for tonight', async ({
	world
}) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world);
	const page = await world.openPhone('Priya');
	// Ready tonight needs three songs (SHELF_MIN).
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, page, q);
	await page.setViewportSize(PHONE);
	await page.goto('/');

	await test.step('Song sheet: Add, Save to playlist', async () => {
		const shelf = page.locator('[data-shelf="ready-tonight"]');
		await expect(shelf).toBeVisible({ timeout: 15_000 });
		await shelf.locator('[data-song-card="tile"] .open').first().click();
		await expectScreen(page, 'G-10');
		await expect(page.locator('[data-region="song-sheet"]').getByRole('button', { name: /^Add/ })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Save to playlist' })).toBeVisible();
	});

	await test.step('Save to playlist → Add to playlist sheet: no lists yet, New playlist', async () => {
		await page.getByRole('button', { name: 'Save to playlist' }).click();
		await expectScreen(page, 'G-15');
		await expect(page.locator('[data-screen="G-15"]')).toContainText('No playlists yet');
		await expect(page.getByRole('button', { name: 'New playlist' })).toBeVisible();
	});

	await test.step('New playlist, no name → Give it a name', async () => {
		await page.getByRole('button', { name: 'New playlist' }).click();
		await expectScreen(page, 'G-14');
		await page.getByRole('textbox', { name: 'Name' }).fill('   ');
		await page.getByRole('button', { name: 'Create playlist' }).click();
		await expect(page.getByRole('alert')).toContainText('Give it a name');
	});

	await test.step('name it Warm-ups → saved: back on the song sheet, Saved', async () => {
		await page.getByRole('textbox', { name: 'Name' }).fill('Warm-ups');
		await page.getByRole('button', { name: 'Create playlist' }).click();
		await expectScreen(page, 'G-10');
		await expect(page.getByRole('button', { name: 'Saved to a playlist. Change' })).toBeVisible();
	});

	await test.step('a list already → tick one → Saved to Warm-ups, with Undo', async () => {
		await page.getByRole('button', { name: 'Saved to a playlist. Change' }).click();
		await expectScreen(page, 'G-15');
		const warm = page.locator(G15_ROWS).filter({ hasText: 'Warm-ups' });
		await expect(warm).toHaveAttribute('aria-pressed', 'true');
		await expect(page.getByRole('button', { name: 'New playlist' })).toBeVisible();
		// Untick, then tick it again: the tick's own toast.
		await warm.click();
		await expect(warm).toHaveAttribute('aria-pressed', 'false');
		await warm.click();
		const toast = page.locator(TOAST).filter({ hasText: 'Saved to Warm-ups' });
		await expect(toast).toBeVisible({ timeout: 10_000 });
		await expect(toast.getByRole('button', { name: 'Undo' })).toBeVisible();
		await page.getByRole('button', { name: 'Done' }).click();
	});

	await test.step('not kept on this phone → My playlists: lasts for tonight, Keep them for next time', async () => {
		await page.goto('/playlists');
		await expectScreen(page, 'G-12');
		const foot = page.locator('[data-screen="G-12"] [data-region="footnote"]');
		await expect(foot).toContainText('These last for tonight.');
		await expect(foot.getByRole('link', { name: 'Keep them for next time' })).toBeVisible();
	});

	await test.step('kept on this phone → lasts for next time', async () => {
		expect((await page.request.post('/api/me/keep')).ok()).toBe(true);
		await page.reload();
		await expect(page.locator('[data-screen="G-12"] [data-region="footnote"]')).toContainText(
			'Kept with your account, so they last for next time.'
		);
	});
	await worker.stop();
});

test('flow 13: Playlists with no lists → Save songs you love for next time, New playlist', async ({ world }) => {
	const page = await world.openPhone('Priya');
	await page.setViewportSize(PHONE);
	await page.goto('/playlists');
	await expectScreen(page, 'G-12');
	await expect(page.locator('[data-screen="G-12"]')).toContainText('Save songs you love for next time');
	await expect(page.getByRole('button', { name: 'New playlist' })).toBeVisible();
});

test('flow 13: a playlist → Add one song, Add all, move, remove with Undo, Rename, Delete with Undo', async ({
	world
}) => {
	test.setTimeout(180_000);
	const page = await world.openPhone('Priya');
	await page.setViewportSize(PHONE);
	const songIds = await playlist(world, page, 'Road trip', ['believin', 'caroline', 'bohemian', 'prayer']);
	const cmds = recordCmds(page);
	await page.goto('/playlists');

	await test.step('My playlists → Playlist: songs in my order', async () => {
		await expectScreen(page, 'G-12');
		await page.getByRole('link', { name: 'Road trip, 4 songs' }).click();
		await expectScreen(page, 'G-13');
		await expect(page.getByRole('heading', { level: 1, name: 'Road trip' })).toBeVisible();
		await expect(page.locator(ROWS)).toHaveCount(4, { timeout: 15_000 });
	});
	const titles = await order(page);

	await test.step('Add on one song → it goes in my picks', async () => {
		await page.getByRole('button', { name: `More for ${titles[0]}` }).click();
		await page.getByRole('menu').getByRole('menuitem', { name: 'Add to your songs' }).click();
		await expect(page.locator(TOAST)).toContainText('Added', { timeout: 10_000 });
		// The playlist keeps the order the songs went in, so the top row is the first song.
		const adds = ops(cmds, 'line.add');
		expect(adds).toHaveLength(1);
		expect(adds[0].op).toEqual({ op: 'line.add', turnId: expect.stringMatching(UUID), songId: songIds[0] });
	});

	await test.step('Add all → Add all sheet → Add the songs → they play on my turns', async () => {
		await page.getByRole('button', { name: 'Add all' }).click();
		await expectScreen(page, 'G-16');
		await expect(page.getByRole('heading', { level: 2, name: 'Add all of Road trip?' })).toBeFocused();
		await expect(page.locator('[data-screen="G-16"]')).toContainText('songs in this playlist');
		await page
			.locator('[data-screen="G-16"]')
			.getByRole('button', { name: /^Add \d+ songs?$/ })
			.click();
		await expect(page.locator(TOAST)).toContainText(/added from Road trip/, { timeout: 10_000 });
	});

	await test.step('move a song → new order saved', async () => {
		await page.getByRole('button', { name: `More for ${titles[0]}` }).click();
		await page.getByRole('menu').getByRole('menuitem', { name: 'Move down' }).click();
		await expect.poll(() => order(page)).toEqual([titles[1], titles[0], titles[2], titles[3]]);
	});

	await test.step('⋯ Remove → removed from the list, with Undo', async () => {
		await page.getByRole('button', { name: `More for ${titles[3]}` }).click();
		await page.getByRole('menu').getByRole('menuitem', { name: 'Remove from Road trip' }).click();
		await expect(page.locator(ROWS)).toHaveCount(3);
		const toast = page.locator(TOAST).filter({ hasText: 'Removed' });
		await expect(toast).toContainText(`Removed ${titles[3]} from Road trip`);
		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect(page.locator(ROWS)).toHaveCount(4);
	});

	await test.step('Rename → Rename sheet → back on the playlist', async () => {
		await page.getByRole('button', { name: 'Rename' }).click();
		await expectScreen(page, 'G-14');
		await page.getByRole('textbox', { name: 'Name' }).fill('Warm-ups');
		await page.getByRole('button', { name: 'Save name' }).click();
		await expect(page.getByRole('heading', { level: 1, name: 'Warm-ups' })).toBeVisible();
	});

	await test.step('Delete → Delete Warm-ups? → My playlists, with Undo', async () => {
		// Playlist writes are a bucket of 10, one back every 6 s; the setup and the steps above spent it.
		await page.waitForTimeout(13_000);
		await page.getByRole('button', { name: 'Delete playlist' }).click();
		await expectScreen(page, 'G-17');
		await page.getByRole('button', { name: 'Delete it' }).click();
		await expect(page).toHaveURL(/\/playlists$/);
		await expectScreen(page, 'G-12');
		const toast = page.locator(TOAST).filter({ hasText: 'Deleted' });
		await expect(toast).toContainText('Deleted Warm-ups');
		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect(page.getByRole('link', { name: 'Warm-ups, 4 songs' })).toBeVisible();
	});
});

// shortcut: the flow's automatic "Sung by me" list has no screen spec or build yet; it lands with it.
test.fixme('flow 13: Your songs becomes a playlist → Sung by me', async () => {});
