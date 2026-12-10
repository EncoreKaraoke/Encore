// ENC-PL-113 (G-13; D-08, AR-22, AR-23c): one playlist on a real build, previewed (DL-BLD-58), with the demo
// library's songs in it.
// shortcut: no fixtures run in this build, so the `?at=theo` cases (AT-02, AT-04, AT-05's Bohemian and Valerie rows)
// land with the fixture-backed probes and parity, and the tags are unit-tested (playlist-page.test.ts); Rename, Add
// all and Delete open G-14, G-16 and G-17 (AT-03's sheet and delete parts) once those are built.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';

const SONGS = ['believin', 'caroline', 'bohemian', 'prayer'];
const TOAST = '[data-sonner-toast][data-removed="false"]';
const ROWS = '[data-region="songs"] [data-line-row]';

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

const order = (page: Page) => page.locator(`${ROWS} .open b`).allTextContents();
const serverCount = async (page: Page, id: string) =>
	(
		(await page.request.get(`/api/me/playlists/${id}`).then((r) => r.json())) as {
			data: { items: { songId: string }[] };
		}
	).data.items.length;

test.describe('previewed', () => {
	test('G-13-AT-01, §3: the name, the meta line, Add all fully in view at 320 and 130 %; the rows wrap, no sideways scroll', async ({
		world
	}) => {
		const { page } = await roadTrip(world, 'Sam', 320);
		await page.evaluate(() => (document.documentElement.dataset.text = '130'));
		await expect(page.getByRole('heading', { level: 1, name: 'Road trip' })).toBeVisible();
		await expect(page.getByText('4 songs', { exact: true })).toBeVisible();
		// R5-23 (P1): who sees the list is behind the count's (i).
		await page.getByRole('button', { name: 'Who sees this list' }).click();
		await expect(page.getByRole('note')).toHaveText('Only you see this list.');
		await page.keyboard.press('Escape');
		await expect(page.getByRole('note')).toBeHidden();
		await expect(page.getByRole('button', { name: 'Add all' })).toBeInViewport({ ratio: 1 });
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
		// 320: the art drops so the title keeps its width (R4A-09).
		await expect(page.locator(`${ROWS} .art`).first()).toBeHidden();
		await expect(page.getByRole('button', { name: 'Rename' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Delete playlist' })).toBeVisible();
	});

	test('G-13-AT-05: a new list is "No songs yet" with Find a song; an unknown one is "That playlist is gone"', async ({
		world
	}) => {
		const page = await world.openPhone('Bo');
		const made = (await page.request.post('/api/me/playlists', { data: { name: 'Go-tos' } }).then((r) => r.json())) as {
			data: { id: string };
		};
		await page.goto(`/playlists/${made.data.id}`);
		await expect(page.getByRole('heading', { level: 3, name: 'No songs yet' })).toBeVisible();
		await expect(page.getByRole('link', { name: 'Find a song' })).toHaveAttribute('href', '/search');
		await expect(page.getByRole('button', { name: 'Add all' })).toHaveCount(0);
		await page.goto('/playlists/nope');
		await expect(page.getByRole('heading', { level: 1, name: 'Playlist' })).toBeVisible();
		await expect(page.getByRole('heading', { level: 3, name: 'That playlist is gone' })).toBeVisible();
		await expect(page.getByRole('link', { name: 'Back to Discover' })).toBeVisible();
	});

	test('G-13-AT-06: the grip by keyboard: nothing before Space, Space ↓ ↓ Space drops it 3rd with Undo; Esc puts it back', async ({
		world
	}) => {
		const { page, id, titles } = await roadTrip(world, 'Cy');
		const first = titles[0]!;
		const grip = page.locator(ROWS).first().locator('.grip');
		await grip.focus();
		await page.keyboard.press('ArrowDown');
		expect((await order(page))[0]).toBe(first);
		await expect(page.locator(ROWS).first().locator('[aria-live]')).toHaveText(
			`Press Space to pick up ${first} first.`
		);
		await page.keyboard.press('Space');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Space');
		await expect.poll(() => order(page)).toEqual([titles[1], titles[2], first, titles[3]]);
		const toast = page.locator(TOAST);
		await expect(toast).toContainText(`Moved ${first}.`);
		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => order(page)).toEqual(titles);
		expect(await serverCount(page, id)).toBe(4);
		// Esc while picked up restores the order.
		await page.locator(ROWS).first().locator('.grip').focus();
		await page.keyboard.press('Space');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Escape');
		await expect.poll(() => order(page)).toEqual(titles);
	});

	test('G-13-AT-08: ⋯ › Remove from Road trip moves focus to the next row’s open button; Undo brings it back', async ({
		world
	}) => {
		const { page, id, titles } = await roadTrip(world, 'Di');
		await page.getByRole('button', { name: `More for ${titles[0]}` }).click();
		const menu = page.getByRole('menu');
		await expect(menu.getByRole('menuitem', { name: 'Add to your songs' })).toBeVisible();
		await expect(menu.getByRole('menuitem', { name: 'Move up' })).toBeDisabled();
		await menu.getByRole('menuitem', { name: 'Remove from Road trip' }).click();
		await expect(page.locator(ROWS)).toHaveCount(3);
		await expect(page.locator(ROWS).first().locator('[data-open]')).toBeFocused();
		const toast = page.locator(TOAST);
		await expect(toast).toContainText(`Removed ${titles[0]} from Road trip`);
		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => order(page)).toEqual(titles);
		expect(await serverCount(page, id)).toBe(4);
		await expect(page.getByText('4 songs', { exact: true })).toBeVisible();
	});

	test('G-13 §6: ⋯ › Move down moves the row and hands focus to its grip, where it now is; announced, no toast', async ({
		world
	}) => {
		const { page, titles } = await roadTrip(world, 'Ivy');
		const africa = await page.locator(ROWS).first().locator('.grip').getAttribute('data-grip');
		// Still on Africa's grip once the server's answer has redrawn the list, never on <body> (#2591 review).
		const stays = async (at: number) => {
			await expect(page.locator(ROWS).nth(at).locator('.grip')).toBeFocused();
			await page.waitForTimeout(300);
			expect(await page.evaluate(() => document.activeElement?.getAttribute('data-grip') ?? null)).toBe(africa);
		};
		const move = async (label: 'Move down' | 'Move up') => {
			await page.getByRole('button', { name: `More for ${titles[0]}` }).click();
			const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/items'));
			await page.getByRole('menuitem', { name: label }).click();
			await saved;
		};
		await move('Move down');
		await expect.poll(() => order(page)).toEqual([titles[1], titles[0], titles[2], titles[3]]);
		await stays(1);
		await expect(page.locator('main [aria-live]').last()).toHaveText(`Moved ${titles[0]} to 2nd`);
		await expect(page.locator(TOAST)).toHaveCount(0);
		await move('Move down');
		await expect.poll(() => order(page)).toEqual([titles[1], titles[2], titles[0], titles[3]]);
		await stays(2);
		await move('Move up');
		await expect.poll(() => order(page)).toEqual([titles[1], titles[0], titles[2], titles[3]]);
		await stays(1);
		await move('Move up');
		await expect.poll(() => order(page)).toEqual(titles);
		await stays(0);
	});

	test('G-13-AT-07, AT-09: a touch swipe past 60 % removes with Undo; a diagonal drag removes nothing; reduced motion rests still', async ({
		world
	}) => {
		const { page, titles } = await roadTrip(world, 'Ed');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		const row = page.locator(ROWS).nth(2);
		const swipe = async (dx: number, dy: number) => {
			const box = (await row.boundingBox())!;
			const x = box.x + box.width * 0.8;
			const y = box.y + box.height / 2;
			const at = (i: number) => ({
				pointerId: 7,
				pointerType: 'touch',
				clientX: x + (dx * i) / 5,
				clientY: y + (dy * i) / 5
			});
			await row.dispatchEvent('pointerdown', { ...at(0), button: 0 });
			for (let i = 1; i <= 5; i++) await row.dispatchEvent('pointermove', at(i));
			await row.dispatchEvent('pointerup', at(5));
		};
		await swipe(-150, 90);
		await expect(page.locator(ROWS)).toHaveCount(4);
		const width = (await row.boundingBox())!.width;
		await swipe(-width * 0.7, 2);
		await expect(page.locator(ROWS)).toHaveCount(3);
		const toast = page.locator(TOAST);
		await expect(toast).toContainText(`Removed ${titles[2]} from Road trip`);
		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => order(page)).toEqual(titles);
		await expect(page.locator(TOAST)).toHaveCount(0, { timeout: 10_000 });
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
	});

	test('G-13-AT-11: wide with a mouse, a drag does not swipe, ⋯ shows, and the 44 px grip shows on hover and focus', async ({
		world
	}) => {
		const { page } = await roadTrip(world, 'Fi', 1280);
		const row = page.locator(ROWS).nth(1);
		const grip = row.locator('.grip');
		const opacity = () => grip.evaluate((el) => getComputedStyle(el).opacity);
		// C-ROW-05: at rest, with the mouse away, the grip waits, keeping its 44 px.
		await page.mouse.move(2, 2);
		await expect.poll(opacity).toBe('0');
		const box = (await grip.boundingBox())!;
		expect(Math.round(box.width)).toBeGreaterThanOrEqual(44);
		expect(Math.round(box.height)).toBeGreaterThanOrEqual(44);
		await expect(row.locator('button.more')).toBeVisible();
		// A mouse drag left past the swipe's 60 % removes nothing (pointer events alone, so no click opens the song).
		const r = (await row.boundingBox())!;
		const at = (i: number) => ({
			pointerId: 9,
			pointerType: 'mouse',
			clientX: r.x + r.width * (0.8 - (0.7 * i) / 5),
			clientY: r.y + r.height / 2
		});
		await row.dispatchEvent('pointerdown', { ...at(0), button: 0 });
		for (let i = 1; i <= 5; i++) await row.dispatchEvent('pointermove', at(i));
		await row.dispatchEvent('pointerup', at(5));
		await expect(page.locator(ROWS)).toHaveCount(4);
		await expect(page.locator(TOAST)).toHaveCount(0);
		// Hover shows it; so does keyboard focus, with the mouse away.
		await row.hover();
		await expect.poll(opacity).toBe('1');
		await page.mouse.move(2, 2);
		await expect.poll(opacity).toBe('0');
		await grip.focus();
		await expect.poll(opacity).toBe('1');
	});

	test('G-13-AT-10: offline, a removal waits on the phone and Add all waits; back online the PUT goes once', async ({
		world
	}) => {
		const { page, titles } = await roadTrip(world, 'Flo');
		// The tap's reason is a chunk loaded on the tap: offline it comes from the service worker, so the page waits to be
		// under it first, as my-playlists' P3 test does (a tap before that toasted nothing, the flake).
		await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
		await page.reload();
		await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker?.controller), { timeout: 10_000 }).toBe(true);
		await expect(page.locator(ROWS)).toHaveCount(4);
		const puts: string[] = [];
		page.on('request', (r) => {
			if (r.method() === 'PUT' && r.url().includes('/items')) puts.push(r.headers()['idempotency-key'] ?? '');
		});
		await page.context().setOffline(true);
		const addAll = page.getByRole('button', { name: 'Add all' });
		// Lean P3 (#4958): Add all and Delete playlist dim, and a tap toasts the reason, opening nothing.
		await expect(addAll).toHaveAttribute('aria-disabled', 'true', { timeout: 6_000 });
		// aria-disabled reads as not enabled to Playwright; a person can still tap it (flow/offline's way).
		await addAll.click({ force: true });
		await expect(page.locator(TOAST)).toContainText('Reconnecting… try again in a moment');
		await page.locator('[data-delete-playlist]').click({ force: true });
		await expect(page.getByRole('alertdialog')).toHaveCount(0);
		await page.getByRole('button', { name: `More for ${titles[1]}` }).click();
		await page.getByRole('menuitem', { name: 'Remove from Road trip' }).click();
		await expect(page.locator(TOAST)).toContainText('Saved on this phone');
		await expect(page.locator(ROWS)).toHaveCount(3);
		expect(puts).toEqual([]);
		await page.context().setOffline(false);
		await expect(addAll).not.toHaveAttribute('aria-disabled', 'true', { timeout: 15_000 });
		await expect.poll(() => puts.length, { timeout: 10_000 }).toBe(1);
		await expect(page.locator(ROWS)).toHaveCount(3);
		await page.waitForTimeout(500);
		expect(puts.length).toBe(1);
	});

	test('G-13-AT-03 (part), §6: from My playlists, Back is /playlists; a row opens the song sheet at /song/…', async ({
		world
	}) => {
		const { page, titles } = await roadTrip(world, 'Gus');
		await page.goto('/playlists');
		await page.getByRole('link', { name: 'Road trip, 4 songs' }).click();
		await expect(page.locator(ROWS)).toHaveCount(4);
		await page.locator(ROWS).first().locator('[data-open]').click();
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
		// Saved as Jo's once the phone knows who it is (`me` can land after the first read).
		await expect
			.poll(() => page.evaluate((k) => localStorage.getItem(k), `enc.playlist.v1.${id}`))
			.toContain('Road trip');
		await page.context().clearCookies();
		await world.joinAs(page, 'Kit');
		await page.goto(`/playlists/${id}`);
		// Jo's list is a 404 for Kit (D-08), and the phone's copy of it never shows.
		await expect(page.getByText('That playlist is gone')).toBeVisible();
		await expect(page.locator(ROWS)).toHaveCount(0);
		expect(await page.evaluate((k) => localStorage.getItem(k), `enc.playlist.v1.${id}`)).toBeNull();
	});

	test('G-13 §7: before the phone knows who it is (no snapshot yet), the list shows and a removal waits on the phone', async ({
		world
	}) => {
		const { page, id, titles } = await roadTrip(world, 'Gil');
		await expect
			.poll(() => page.evaluate((k) => localStorage.getItem(k), `enc.playlist.v1.${id}`))
			.toContain('Road trip');
		// Next load: the socket never answers, so no snapshot names `me`; then the phone goes offline.
		let offline = false;
		// A routed socket opens even with the context offline, which a real offline phone's can't; once offline, a redial
		// is closed instead, so the phone stays offline rather than reading online with no snapshot.
		await page.routeWebSocket(/\/ws/, (ws) => void (offline && ws.close()));
		await page.reload();
		await expect(page.locator(ROWS)).toHaveCount(4);
		offline = true;
		await page.context().setOffline(true);
		await expect(page.getByRole('button', { name: 'Add all' })).toHaveAttribute('aria-disabled', 'true', {
			timeout: 6_000
		});
		const puts: string[] = [];
		page.on('request', (r) => {
			if (r.method() === 'PUT' && r.url().includes('/items')) puts.push(r.url());
		});
		await page.getByRole('button', { name: `More for ${titles[1]}` }).click();
		await page.getByRole('menuitem', { name: 'Remove from Road trip' }).click();
		await expect(page.locator(TOAST)).toContainText('Saved on this phone');
		await expect(page.locator(ROWS)).toHaveCount(3);
		expect(puts).toEqual([]);
		// It waits on the shared own-edit queue (`enc-ops`, QUEUE_KEY in src/lib/party/ops.ts), for this list's items,
		// and the retired page-only store is gone (#5292, #5315).
		const queued = await page.evaluate(() => JSON.parse(localStorage.getItem('enc-ops') ?? '[]'));
		expect(queued).toContainEqual(
			expect.objectContaining({
				kind: 'http',
				method: 'PUT',
				path: `/api/me/playlists/${encodeURIComponent(id)}/items`,
				body: expect.objectContaining({ op: 'remove' })
			})
		);
		expect(await page.evaluate(() => localStorage.getItem('enc.playlist.pending.v1'))).toBeNull();
	});

	// The PR's frames: PLAYLIST_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the list at 390 and 320, ⋯ open, and the empty and gone states', async ({ world }) => {
		const dir = process.env.PLAYLIST_SHOTS;
		test.skip(!dir, 'PLAYLIST_SHOTS not set');
		const { page, titles } = await roadTrip(world, 'Sam');
		await page.evaluate(() => document.fonts.load('700 30px "Encore Sign"').then(() => undefined));
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/list-390.png` });
		await page.getByRole('button', { name: `More for ${titles[2]}` }).click();
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/menu-390.png` });
		await page.keyboard.press('Escape');
		await page.setViewportSize({ width: 320, height: 640 });
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/list-320.png` });
		await page.setViewportSize({ width: 390, height: 844 });
		const made = (await page.request.post('/api/me/playlists', { data: { name: 'Go-tos' } }).then((r) => r.json())) as {
			data: { id: string };
		};
		await page.goto(`/playlists/${made.data.id}`);
		await expect(page.getByText('No songs yet')).toBeVisible();
		await page.screenshot({ path: `${dir}/empty-390.png` });
		await page.goto('/playlists/nope');
		await expect(page.getByText('That playlist is gone')).toBeVisible();
		await page.screenshot({ path: `${dir}/gone-390.png` });
	});
});
