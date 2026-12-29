// ENC-PL-113, ENC-NGYOU-002 (G-13; D-08, AR-22, AR-23c, NG-059, NG-060): one playlist on a real build, previewed
// (DL-BLD-58), with the demo library's songs in it.
// shortcut: no fixtures run in this build, so the `?at=theo` cases land with the fixture-backed probes and parity, and
// the tags are unit-tested (playlist-page.test.ts).
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';

const SONGS = ['believin', 'caroline', 'bohemian', 'prayer'];
const TOAST = '[data-sonner-toast][data-removed="false"]';
const ROWS = '[data-region="songs"] > li';
const HEAD = '[data-region="page-header"]';

/** `name` makes "Road trip" with the four demo songs and opens it. */
async function roadTrip(world: World, name: string, width = 390) {
	const page = await world.openPhone(name);
	const made = (await page.request
		.post('/api/me/playlists', { data: { name: 'Road trip' } })
		.then((r) => r.json())) as {
		data: { id: string };
	};
	const id = made.data.id;
	const tracks = await Promise.all(SONGS.map((q) => world.awaitDemoTrack(q)));
	for (const s of tracks) {
		const res = await page.request.put(`/api/me/playlists/${id}/items`, {
			data: { op: 'add', songId: s.id },
			headers: { 'idempotency-key': crypto.randomUUID() }
		});
		expect(res.ok()).toBe(true);
	}
	await page.setViewportSize({ width, height: 844 });
	await page.goto(`/playlists/${id}`);
	await expect(page.locator(ROWS)).toHaveCount(4, { timeout: 15_000 });
	return { page, id, titles: tracks.map((s) => s.title) };
}

const order = (page: Page) => page.locator(`${ROWS} .tx > span:first-child`).allTextContents();
const serverOrder = async (page: Page, id: string) => {
	const body = (await page.request.get(`/api/me/playlists/${id}`).then((r) => r.json())) as {
		data: { items: { songId: string }[]; songs: { id: string; title: string }[] };
	};
	return body.data.items.map((i) => body.data.songs.find((s) => s.id === i.songId)?.title);
};
const songMenu = (page: Page, at: number) =>
	page.locator(ROWS).nth(at).getByRole('button', { name: 'Song menu' }).click();
const headMenu = (page: Page) => page.locator(`${HEAD} [data-more]`).click();

test.describe('previewed', () => {
	test('G-13-AT-01, NG-060: the mosaic, name and "4 songs · 0 ready"; the header ⋯ holds Rename, Edit order, Delete; no Add all', async ({
		world
	}) => {
		const { page } = await roadTrip(world, 'Sam', 320);
		await expect(page.getByRole('heading', { level: 1, name: 'Road trip' })).toBeVisible();
		// With no worker the demo songs aren't made yet, so none is ready.
		await expect(page.getByText('4 songs · 0 ready', { exact: true })).toBeVisible();
		await expect(page.locator('[data-region="mosaic"]')).toBeVisible();
		// NG-059: Add all is cut; a swipe adds.
		await expect(page.getByRole('button', { name: 'Add all' })).toHaveCount(0);
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
		await headMenu(page);
		const menu = page.getByRole('menu');
		await expect(menu.getByRole('menuitem')).toHaveText([/Rename$/, /Edit order$/, /Delete playlist$/]);
		await page.keyboard.press('Escape');
		await expect(menu).toHaveCount(0);
	});

	test('G-13-AT-05: a new list is "No songs yet" with Find a song; an unknown one is "That playlist is gone"', async ({
		world
	}) => {
		const page = await world.openPhone('Bo');
		const made = (await page.request.post('/api/me/playlists', { data: { name: 'Go-tos' } }).then((r) => r.json())) as {
			data: { id: string };
		};
		await page.goto(`/playlists/${made.data.id}`);
		await expect(page.getByRole('heading', { level: 2, name: 'No songs yet' })).toBeVisible();
		await expect(page.getByRole('link', { name: 'Find a song' })).toHaveAttribute('href', '/search');
		await page.goto('/playlists/nope');
		await expect(page.getByRole('heading', { level: 1, name: 'Playlist' })).toBeVisible();
		await expect(page.getByRole('heading', { level: 2, name: 'That playlist is gone' })).toBeVisible();
	});

	test('AT-YOU-04: Edit order shows grips and Done, no ⋯; Space ↓ ↓ Space saves the order; Done leaves it', async ({
		world
	}) => {
		const { page, id, titles } = await roadTrip(world, 'Cy');
		await headMenu(page);
		await page.getByRole('menuitem', { name: 'Edit order' }).click();
		await expect(page).toHaveURL(/\?edit/);
		await expect(page.locator(`${HEAD} [data-done]`)).toBeFocused();
		await expect(page.locator(`${ROWS} .grip`)).toHaveCount(4);
		await expect(page.getByRole('button', { name: 'Song menu' })).toHaveCount(0);
		const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/items'));
		await page.locator(ROWS).first().locator('.grip').focus();
		await page.keyboard.press('Space');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Space');
		await saved;
		const moved = [titles[1], titles[2], titles[0], titles[3]];
		await expect.poll(() => order(page)).toEqual(moved);
		await expect.poll(() => serverOrder(page, id)).toEqual(moved);
		// Each drop saves at once and is said, with no toast.
		await expect(page.locator(TOAST)).toHaveCount(0);
		await page.locator(`${HEAD} [data-done]`).click();
		await expect(page).not.toHaveURL(/\?edit/);
		await expect(page.locator(`${HEAD} [data-more]`)).toBeFocused();
		await expect(page.locator(`${ROWS} .grip`)).toHaveCount(0);
		await page.reload();
		await expect.poll(() => order(page)).toEqual(moved);
	});

	test('NG-060: the song ⋯ › Remove from playlist moves focus to the next row; Undo brings it back', async ({
		world
	}) => {
		const { page, id, titles } = await roadTrip(world, 'Di');
		await songMenu(page, 0);
		const menu = page.getByRole('menu');
		// The demo songs have no artist on record, so there is no Go to.
		await expect(menu.getByRole('menuitem')).toHaveText([
			/Add to the line$/,
			/Save to a playlist$/,
			/Sing it with someone$/,
			/Report a problem$/,
			/Remove from playlist$/
		]);
		await menu.getByRole('menuitem', { name: 'Remove from playlist' }).click();
		await expect(page.locator(ROWS)).toHaveCount(3);
		await expect(page.locator(ROWS).first().locator('.open')).toBeFocused();
		const toast = page.locator(TOAST);
		await expect(toast).toContainText(`Removed ${titles[0]} from Road trip`);
		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => order(page)).toEqual(titles);
		await expect.poll(() => serverOrder(page, id)).toEqual(titles);
	});

	test('AT-YOU-05: Delete playlist asks in the alert, then Playlists says Deleted with Undo, which restores it', async ({
		world
	}) => {
		const { page } = await roadTrip(world, 'Ann');
		await headMenu(page);
		await page.getByRole('menuitem', { name: 'Delete playlist' }).click();
		const alert = page.getByRole('alertdialog');
		await expect(alert).toContainText('Delete Road trip?');
		await expect(alert).toContainText('4 songs. Songs already in the line stay.');
		await alert.getByRole('button', { name: 'Delete', exact: true }).click();
		await expect(page).toHaveURL(/\/playlists$/);
		const toast = page.locator(TOAST);
		await expect(toast).toContainText('Deleted Road trip');
		await expect(page.getByRole('link', { name: 'Road trip, 4 songs' })).toHaveCount(0);
		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect(page.getByRole('link', { name: 'Road trip, 4 songs' })).toBeVisible();
	});

	test('wide (spot-playlist-menu): the header ⋯ is Playlist options, and Delete asks in place', async ({ world }) => {
		const { page } = await roadTrip(world, 'Fi', 1280);
		await headMenu(page);
		await expect(page).toHaveURL(/\/options$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Playlist options' })).toBeVisible();
		await page.getByRole('button', { name: 'Delete playlist' }).click();
		await expect(page.getByText('Delete Road trip?')).toBeVisible();
		await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
		await page.getByRole('button', { name: 'Cancel' }).click();
		await page.getByRole('button', { name: 'Edit order' }).click();
		await expect(page).toHaveURL(/\/playlists\/[^/]+\?edit/);
		await expect(page.locator(`${ROWS} .grip`)).toHaveCount(4);
		// Edit order took the playlist's own entry: Back leaves the playlist, it doesn't show it again.
		await page.locator(`${HEAD} [data-done]`).click();
		// Done's replace lands once its navigation ends; a Back before that leaves `?edit` in history (#6352).
		await expect(page).not.toHaveURL(/\?edit/);
		await page.goBack();
		await expect(page).not.toHaveURL(/\/playlists\//);
		await page.goForward();
		await expect(page.locator(ROWS)).toHaveCount(4);
		await headMenu(page);
		await expect(page).toHaveURL(/\/options$/);
		await page.getByRole('button', { name: 'Delete playlist' }).click();
		await page.getByRole('button', { name: 'Delete', exact: true }).click();
		await expect(page).toHaveURL(/\/playlists$/);
		await expect(page.locator(TOAST)).toContainText('Deleted Road trip');
		// Playlists took the playlist's entry too, so Back never lands on the deleted list.
		await page.goBack();
		await expect(page).not.toHaveURL(/\/playlists\//);
	});

	test('G-13-AT-10: offline, a removal waits on the phone; back online the PUT goes once', async ({ world }) => {
		const { page } = await roadTrip(world, 'Flo');
		await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
		await page.reload();
		await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker?.controller), { timeout: 10_000 }).toBe(true);
		await expect(page.locator(ROWS)).toHaveCount(4);
		const puts: string[] = [];
		page.on('request', (r) => {
			if (r.method() === 'PUT' && r.url().includes('/items')) puts.push(r.headers()['idempotency-key'] ?? '');
		});
		await page.context().setOffline(true);
		await expect(page.locator('[data-song-row][data-status="offline"]').first()).toBeVisible({ timeout: 6_000 });
		await songMenu(page, 1);
		await page.getByRole('menuitem', { name: 'Remove from playlist' }).click();
		await expect(page.locator(TOAST)).toContainText('Saved on this phone');
		await expect(page.locator(ROWS)).toHaveCount(3);
		expect(puts).toEqual([]);
		await page.context().setOffline(false);
		await expect.poll(() => puts.length, { timeout: 15_000 }).toBe(1);
		await expect(page.locator(ROWS)).toHaveCount(3);
		await page.waitForTimeout(500);
		expect(puts.length).toBe(1);
	});

	test('G-13-AT-03 (part), §6: from Playlists, Back is /playlists; a row opens the song sheet at /song/…', async ({
		world
	}) => {
		const { page, titles } = await roadTrip(world, 'Gus');
		await page.goto('/playlists');
		await page.getByRole('link', { name: 'Road trip, 4 songs' }).click();
		await expect(page.locator(ROWS)).toHaveCount(4);
		await page.locator(ROWS).first().locator('.open').click();
		await expect(page).toHaveURL(/\/song\//);
		await page.goBack();
		await expect(page).toHaveURL(/\/playlists\/[^/]+$/);
		await expect(page.locator(ROWS).first()).toContainText(titles[0]!);
		await page.getByRole('button', { name: 'Back' }).first().click();
		await expect(page).toHaveURL(/\/playlists$/);
	});

	test("G-13 §7 (#2579 review): another person's copy of a list on this phone never shows, even when the read fails", async ({
		world
	}) => {
		const page = await world.openPhone('Hal');
		await page.goto('/playlists/pl-x');
		await expect(page.getByText('That playlist is gone')).toBeVisible();
		await page.evaluate(() =>
			localStorage.setItem(
				'enc.playlist.v1.pl-x',
				JSON.stringify({
					owner: 'someone-else',
					pl: {
						id: 'pl-x',
						name: 'Not yours',
						count: 0,
						readyCount: 0,
						updatedAt: '',
						preview: [],
						items: [],
						songs: []
					}
				})
			)
		);
		await page.route('**/api/me/playlists/pl-x', (r) => r.abort());
		await page.reload();
		await expect(page.getByText("This playlist didn't load")).toBeVisible();
		await expect(page.getByText('Not yours')).toHaveCount(0);
		expect(await page.evaluate(() => localStorage.getItem('enc.playlist.v1.pl-x'))).toBeNull();
	});

	test("G-13 §7: someone else on the same phone never sees the last guest's copy of a list", async ({ world }) => {
		const { page, id } = await roadTrip(world, 'Jo');
		await expect
			.poll(() => page.evaluate((k) => localStorage.getItem(k), `enc.playlist.v1.${id}`))
			.toContain('Road trip');
		await page.context().clearCookies();
		await world.joinAs(page, 'Kit');
		await page.goto(`/playlists/${id}`);
		await expect(page.getByText('That playlist is gone')).toBeVisible();
		await expect(page.locator(ROWS)).toHaveCount(0);
		expect(await page.evaluate((k) => localStorage.getItem(k), `enc.playlist.v1.${id}`)).toBeNull();
	});

	// The PR's frames: PLAYLIST_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the list at 390 and 360, the menus, Edit order, the alert, and wide', async ({ world }) => {
		const dir = process.env.PLAYLIST_SHOTS;
		test.skip(!dir, 'PLAYLIST_SHOTS not set');
		const { page } = await roadTrip(world, 'Sam');
		await page.evaluate(() => document.fonts.load('700 30px "Encore Sign"').then(() => undefined));
		const shot = async (name: string) => {
			await page.waitForTimeout(400);
			await page.screenshot({ path: `${dir}/${name}.png` });
		};
		await shot('list-390');
		await headMenu(page);
		await shot('head-menu-390');
		await page.keyboard.press('Escape');
		await songMenu(page, 2);
		await shot('song-menu-390');
		await page.keyboard.press('Escape');
		await headMenu(page);
		await page.getByRole('menuitem', { name: 'Edit order' }).click();
		await shot('edit-390');
		await page.locator(`${HEAD} [data-done]`).click();
		await page.setViewportSize({ width: 360, height: 780 });
		await shot('list-360');
		await headMenu(page);
		await page.getByRole('menuitem', { name: 'Delete playlist' }).click();
		await shot('delete-360');
		await page.keyboard.press('Escape');
		await page.goto('/playlists');
		await shot('playlists-360');
		for (const [w, h] of [
			[1180, 820],
			[820, 1180]
		] as const) {
			await page.setViewportSize({ width: w, height: h });
			await page.goBack();
			await expect(page.locator(ROWS)).toHaveCount(4);
			await shot(`list-${w}x${h}`);
			await headMenu(page);
			if (w >= 1024) {
				await page.getByRole('button', { name: 'Delete playlist' }).click();
				await shot(`options-${w}x${h}`);
				await page.getByRole('button', { name: 'Cancel' }).click();
				await page.goBack();
			} else {
				await shot(`head-menu-${w}x${h}`);
				await page.keyboard.press('Escape');
			}
			await page.goto('/playlists');
			await shot(`playlists-${w}x${h}`);
		}
	});
});
