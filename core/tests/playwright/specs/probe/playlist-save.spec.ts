// ENC-PL-115 (G-15; D-08, AR-32): Save to playlist on a real build, previewed (DL-BLD-58).
// shortcut: no fixtures run in this build, so `?at=theo` parity (AT-02, AT-04) lands with the fixture-backed probes.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';

const SHEET = '[data-screen="G-15"]';
const TOAST = '[data-sonner-toast][data-removed="false"]';
const RECONNECTING = 'Reconnecting… try again in a moment';
const ROWS = `${SHEET} [data-region="lists"] button`;

/** `name` has three lists, the demo track in "Shower songs"; returns the track. */
async function lists(world: World, page: Page, q = 'caroline') {
	const track = await world.awaitDemoTrack(q);
	const make = async (name: string) =>
		(
			(await page.request.post('/api/me/playlists', { data: { name } }).then((r) => r.json())) as {
				data: { id: string };
			}
		).data.id;
	const shower = await make('Shower songs');
	await page.request.put(`/api/me/playlists/${shower}/items`, {
		data: { op: 'add', songId: track.id },
		headers: { 'idempotency-key': crypto.randomUUID() }
	});
	await make('Maybe one day');
	await make('Road trip');
	return track;
}
const row = (page: Page, name: string) => page.locator(ROWS).filter({ hasText: name });

test.describe('previewed', () => {
	test('G-15-AT-01, AT-05, AT-08: cold /save/…: the song’s list ticked, Done in view at 320 and 130 %, the Tab order; Esc is home', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		const track = await lists(world, page);
		await page.setViewportSize({ width: 320, height: 640 });
		await page.goto(`/save/${track.id}`);
		await page.evaluate(() => (document.documentElement.dataset.text = '130'));
		await expect(page.locator(ROWS)).toHaveCount(3);
		await expect(page.getByRole('button', { name: 'Done' })).toBeInViewport({ ratio: 1 });
		await expect(row(page, 'Shower songs')).toHaveAttribute('aria-pressed', 'true');
		await expect(row(page, 'Road trip')).toHaveAttribute('aria-pressed', 'false');
		await expect(page.getByRole('group', { name: 'Your playlists' })).toBeVisible();
		await expect(page.getByRole('heading', { level: 2, name: 'Save to playlist' })).toBeFocused();
		const names: string[] = [];
		// A body that scrolls (320 at 130 %) is a tab stop of its own (C-SHT-01), so the order is read among the named ones.
		for (let i = 0; i < 7; i++) {
			await page.keyboard.press('Tab');
			names.push(
				await page.evaluate(
					() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent?.trim() || ''
				)
			);
		}
		const order = ['Road trip, 0 songs', 'Maybe one day, 0 songs', 'Shower songs, 1 song', 'New playlist', 'Done'];
		expect(names.filter((n) => order.includes(n))).toEqual(order);
		await page.keyboard.press('Escape');
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page).toHaveURL(/:\d+\/$/);
	});

	test('G-15-AT-06, AT-07, AT-09: tick and untick save at once and toast with Undo; Undo puts each back; nothing moves at rest', async ({
		world
	}) => {
		const page = await world.openPhone('Bo');
		const track = await lists(world, page);
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto(`/save/${track.id}`);
		await expect(page.locator(ROWS)).toHaveCount(3);
		const road = row(page, 'Road trip');
		await road.click();
		await expect(road).toHaveAttribute('aria-pressed', 'true');
		await expect(road).toHaveAccessibleName('Road trip, 1 song');
		await expect(page.locator(TOAST)).toContainText('Saved to Road trip');
		// S-05 with a sheet still up: the toast sits at the top, clear of the sheet's footer button.
		const toastBox = (await page.locator(TOAST).boundingBox())!;
		const foot = (await page.locator('[data-region="sheet-foot"]').boundingBox())!;
		expect(toastBox.y + toastBox.height).toBeLessThanOrEqual(foot.y);
		if (process.env.PLAYLIST_SHOTS)
			await page.screenshot({ path: `${process.env.PLAYLIST_SHOTS}/toast-over-sheet-390.png` });
		await page.locator(TOAST).getByRole('button', { name: 'Undo' }).click();
		await expect(road).toHaveAttribute('aria-pressed', 'false');
		await expect(road).toHaveAccessibleName('Road trip, 0 songs');
		const shower = row(page, 'Shower songs');
		await shower.click();
		await expect(shower).toHaveAttribute('aria-pressed', 'false');
		await expect(page.locator(TOAST)).toContainText('Removed from Shower songs');
		await page.locator(TOAST).getByRole('button', { name: 'Undo' }).click();
		await expect(shower).toHaveAttribute('aria-pressed', 'true');
		// The server agrees: Shower songs holds it again.
		const back = (await page.request.get(`/api/me/playlists?songId=${track.id}`).then((r) => r.json())) as {
			data: { name: string; containsItemId?: string }[];
		};
		expect(back.data.filter((p) => p.containsItemId).map((p) => p.name)).toEqual(['Shower songs']);
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);

		// #2793: a toast keeps the place it was shown in until it goes: Done closes the sheet under it, and it stays put.
		await road.click();
		await expect(page.locator(TOAST)).toContainText('Saved to Road trip');
		const shown = (await page.locator(TOAST).boundingBox())!;
		await page.getByRole('button', { name: 'Done' }).click();
		await expect(page.locator('[data-region="sheet-foot"]')).toHaveCount(0);
		await expect(page.locator(TOAST)).toContainText('Saved to Road trip');
		expect(Math.abs((await page.locator(TOAST).boundingBox())!.y - shown.y)).toBeLessThanOrEqual(1);
	});

	test('G-15-AT-05 (empty), AT-11, G-14 song mode: no lists; New playlist names one with the song first; back on G-15 it’s ticked', async ({
		world
	}) => {
		const page = await world.openPhone('Cy');
		const track = await world.awaitDemoTrack('caroline');
		await page.goto(`/save/${track.id}`);
		await expect(page.locator(SHEET)).toContainText('No playlists yet');
		await expect(page.locator(SHEET)).toContainText(`Make one and ${track.title} goes straight in.`);
		await page.getByRole('button', { name: 'New playlist' }).click();
		const g14 = page.locator('[data-screen="G-14"]');
		await expect(g14).toContainText('Goes in first');
		await expect(g14).toContainText(track.title);
		// G-14 §3: the song card has its art at the row size, beside "Goes in first" and the title (#2015).
		const art = g14.locator('[data-region="song"] .art');
		await expect(art).toBeVisible();
		const [artBox, card] = [(await art.boundingBox())!, (await g14.locator('[data-region="song"]').boundingBox())!];
		expect(artBox.width).toBeGreaterThan(40);
		expect(artBox.x).toBeLessThan(card.x + card.width / 3);
		if (process.env.PLAYLIST_SHOTS) await page.screenshot({ path: `${process.env.PLAYLIST_SHOTS}/g14-song-390.png` });
		await page.getByRole('textbox', { name: 'Name' }).fill('Big nights');
		await page.getByRole('button', { name: 'Create playlist' }).click();
		await expect(page.locator(TOAST)).toContainText(`Saved ${track.title} to Big nights`);
		// A cold G-15 has no song sheet under it, so G-14 goes back to G-15, which shows the new list ticked.
		await expect(row(page, 'Big nights')).toHaveAttribute('aria-pressed', 'true');
		await expect(page).toHaveURL(new RegExp(`/save/${track.id}$`));
	});

	test('G-15-AT-10 (part): offline a tick waits on this phone and is sent on reconnect; New playlist is lean P3', async ({
		world
	}) => {
		const page = await world.openPhone('Di');
		const track = await lists(world, page);
		await page.goto(`/save/${track.id}`);
		await expect(page.locator(ROWS)).toHaveCount(3);
		// Under the service worker, so the tap's reason chunk loads with no network.
		await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
		await page.reload();
		await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker?.controller), { timeout: 10_000 }).toBe(true);
		await expect(page.locator(ROWS)).toHaveCount(3);
		await page.context().setOffline(true);
		// The sheet's own New playlist: the page behind it has one too. A list needs a server id, so it dims.
		const add = page.getByLabel('Save to playlist').getByRole('button', { name: 'New playlist' });
		await expect(add).toHaveAttribute('aria-disabled', 'true', { timeout: 6_000 });
		const reason = await add.getAttribute('aria-describedby');
		await expect(page.locator(`[id="${reason}"]`)).toHaveText(RECONNECTING);
		// A tick still works: it waits on the own-edit queue (AR-23c).
		const road = row(page, 'Road trip');
		await expect(road).not.toHaveAttribute('aria-disabled');
		await road.click();
		await expect(road).toHaveAttribute('aria-pressed', 'true');
		await expect(page.locator(TOAST)).toContainText('Saved on this phone');
		await page.context().setOffline(false);
		// Sent on reconnect: the server agrees.
		await expect
			.poll(
				async () => {
					const r = (await page.request.get(`/api/me/playlists?songId=${track.id}`).then((x) => x.json())) as {
						data: { name: string; containsItemId?: string }[];
					};
					return r.data
						.filter((p) => p.containsItemId)
						.map((p) => p.name)
						.sort();
				},
				{ timeout: 15_000 }
			)
			.toEqual(['Road trip', 'Shower songs']);
		await expect(road).toHaveAttribute('aria-pressed', 'true');
	});

	test('G-15-AT-03, AT-07 (song sheet): Save to playlist opens /save/…; Back is the song sheet; a new list from it lands back there', async ({
		world
	}) => {
		test.setTimeout(180_000);
		const worker = await startFakeWorker(world);
		const page = await world.openPhone('Ed');
		for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, page, q);
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/');
		const shelf = page.locator('[data-shelf="ready-tonight"]');
		await expect(shelf).toBeVisible({ timeout: 15_000 });
		await shelf.locator('[data-song-card="tile"] .open').first().click();
		await expect(page).toHaveURL(/\/song\//);
		const songUrl = page.url();
		await page.getByRole('button', { name: 'Save to playlist' }).click();
		await expect(page).toHaveURL(/\/save\//);
		await expect(page.locator(SHEET)).toBeVisible();
		await page.goBack();
		await expect(page).toHaveURL(songUrl);
		await expect(page.locator('[data-region="song-sheet"]')).toBeVisible();
		// Make a list from it: back on the song sheet, now saved.
		await page.getByRole('button', { name: 'Save to playlist' }).click();
		await page.getByRole('button', { name: 'New playlist' }).click();
		await page.getByRole('textbox', { name: 'Name' }).fill('Big nights');
		await page.getByRole('button', { name: 'Create playlist' }).click();
		await expect(page).toHaveURL(songUrl);
		await expect(page.locator('[data-region="song-sheet"]')).toBeVisible();
		await expect(page.getByRole('button', { name: 'Saved to a playlist. Change' })).toBeVisible();
		await worker.stop();
	});

	// The PR's frames: PLAYLIST_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the lists at 390 and 320, and no lists', async ({ world }) => {
		const dir = process.env.PLAYLIST_SHOTS;
		test.skip(!dir, 'PLAYLIST_SHOTS not set');
		const page = await world.openPhone('Sam');
		const empty = await world.awaitDemoTrack('prayer');
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto(`/save/${empty.id}`);
		await expect(page.locator(SHEET)).toContainText('No playlists yet');
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/empty-390.png` });
		const track = await lists(world, page);
		await page.goto(`/save/${track.id}`);
		await expect(page.locator(ROWS)).toHaveCount(3);
		await page.evaluate(() => document.fonts.load('700 30px "Encore Sign"').then(() => undefined));
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/lists-390.png` });
		await page.setViewportSize({ width: 320, height: 640 });
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/lists-320.png` });
	});
});
