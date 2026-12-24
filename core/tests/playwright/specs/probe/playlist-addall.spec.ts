// ENC-PL-116 (G-16; D-04, D-08, AR-32): Add all on a real build, previewed (DL-BLD-58), with the demo library's four
// songs in a list. With no worker they aren't made yet, so they count as needing to get ready.
// shortcut: no fixtures run in this build, so `?at=theo` parity and the fixture states (AT-02, AT-04, AT-05's
// Road trip and addall-limit cases) land with the fixture-backed probes; the rows and the toast are unit-tested
// (playlist-addall.test.ts).
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';

const SHEET = '[data-screen="G-16"]';
const TOAST = '[data-sonner-toast][data-removed="false"]';
const SONGS = ['believin', 'caroline', 'bohemian', 'prayer'];

/** `name` makes "Road trip" with the four demo songs and opens it, under a Songs in queue of 3 so one doesn't fit. */
async function roadTrip(world: World, name: string, width = 390, height = 844) {
	const page = await world.openPhone(name);
	const room = await page.request.put('/api/room/settings', { data: { patch: { songsPerGuest: 3 } } });
	expect(room.status(), await room.text()).toBe(200);
	const made = (await page.request
		.post('/api/me/playlists', { data: { name: 'Road trip' } })
		.then((r) => r.json())) as { data: { id: string } };
	const id = made.data.id;
	for (const q of SONGS) {
		const s = await world.awaitDemoTrack(q);
		await page.request.put(`/api/me/playlists/${id}/items`, {
			data: { op: 'add', songId: s.id },
			headers: { 'idempotency-key': crypto.randomUUID() }
		});
	}
	await page.setViewportSize({ width, height });
	await page.goto(`/playlists/${id}`);
	await expect(page.locator('[data-region="songs"] [data-line-row]')).toHaveCount(4, { timeout: 15_000 });
	return { page, id };
}
const open = async (page: Page) => {
	await page.getByRole('button', { name: 'Add all' }).click();
	await expect(page.locator(SHEET)).toBeVisible();
};

// NG-059 (F-30): the playlist page no longer has Add all (ENC-NGYOU-002), so nothing on a phone opens G-16; the sheet
// and this probe go with its code in ENC-NGBE-090.
test.describe.skip('previewed', () => {
	test('G-16-AT-01, AT-05, AT-07: at 320 the summary and Add 3 songs in view; focus and Tab; Esc and Back keep the page', async ({
		world
	}) => {
		const { page, id } = await roadTrip(world, 'Sam', 320, 640);
		await open(page);
		await expect(page.getByRole('heading', { level: 2, name: 'Add all of Road trip?' })).toBeFocused();
		// G-16 §4 (#4959): the dialog's name is the screen's, not the title's.
		await expect(page.getByRole('dialog', { name: 'Add all to the line' })).toBeVisible();
		await expect(page.locator(SHEET)).not.toContainText('in this playlist');
		// None ready: no "0 ready" row.
		await expect(page.locator(SHEET)).not.toContainText('0 ready');
		// #5160: the box's own make time where its history has one, else no number.
		await expect(page.locator(SHEET)).toContainText(/4 to make, up to \d+ min each|4 need getting ready first/);
		// roadTrip sets the room's pick limit to 3 (the default is 10), so one doesn't fit (AT-05's limit case) and the button counts what does.
		await expect(page.locator(SHEET)).toContainText('Only 3 fit your picks right now');
		const add = page.getByRole('button', { name: 'Add 3 songs' });
		await expect(add).toBeInViewport({ ratio: 1 });
		const names: string[] = [];
		for (let i = 0; i < 6; i++) {
			await page.keyboard.press('Tab');
			names.push(
				await page.evaluate(
					() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent?.trim() || ''
				)
			);
		}
		// A body that scrolls is a tab stop of its own (C-SHT-01), so the order is read among the named ones; the trap
		// may wrap within six Tabs, so the first pass is what counts.
		const order = ['Add 3 songs', 'Cancel'];
		expect(names.filter((n) => order.includes(n)).slice(0, 2)).toEqual(order);
		await page.keyboard.press('Escape');
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Add all' })).toBeFocused();
		await expect(page).toHaveURL(new RegExp(`/playlists/${id}$`));
		// Back closes it too, and keeps the page.
		await open(page);
		await page.goBack();
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page).toHaveURL(new RegExp(`/playlists/${id}$`));
	});

	test('G-16-AT-06, AT-03, AT-05 (nothing): Add 3 songs toasts with Undo; Undo takes them out; added again, there’s nothing to add', async ({
		world
	}) => {
		const { page, id } = await roadTrip(world, 'Bo');
		await open(page);
		await page.getByRole('button', { name: 'Add 3 songs' }).click();
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page).toHaveURL(new RegExp(`/playlists/${id}$`));
		const toast = page.locator(TOAST);
		await expect(toast).toContainText('3 added from Road trip');
		// How many of the list are in your songs, as the server's preview counts them.
		const mine = () =>
			page.request
				.post(`/api/me/playlists/${id}/add-all/preview`)
				.then((r) => r.json() as Promise<{ data: { already: number } }>)
				.then((b) => b.data.already);
		await expect.poll(mine).toBe(3);
		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(mine).toBe(0);
		// Add them again: a second Add all has nothing left to add.
		await open(page);
		await page.getByRole('button', { name: 'Add 3 songs' }).click();
		await expect.poll(mine).toBe(3);
		await open(page);
		await expect(page.locator(SHEET)).toContainText('3 already in your songs');
		const nothing = page.getByRole('button', { name: 'Nothing to add' });
		await expect(nothing).toBeDisabled();
		const reason = await nothing.getAttribute('aria-describedby');
		// Here the fourth doesn't fit (the picks are full), so the reason says that, and there's no "Only 0 fit" row.
		await expect(page.locator(`[id="${reason}"]`)).toHaveText(
			"That's all you can have in the line for now. One of yours has to play first."
		);
		await expect(page.locator(SHEET)).not.toContainText('Only 0 fit');
		await expect(page.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
	});

	test('G-16-AT-08, AT-09: nothing moves at rest; offline, Add waits with its reason', async ({ world }) => {
		const { page } = await roadTrip(world, 'Cy');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await open(page);
		await expect(page.getByRole('button', { name: 'Add 3 songs' })).toBeEnabled();
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
		await page.context().setOffline(true);
		const add = page.getByRole('button', { name: 'Add 3 songs' });
		// Lean P3 (#4958): it dims, and a tap toasts the reason, sending nothing.
		await expect(add).toHaveAttribute('aria-disabled', 'true', { timeout: 6_000 });
		// aria-disabled reads as not enabled to Playwright; a person can still tap it (flow/offline's way).
		await add.click({ force: true });
		await expect(page.locator(TOAST)).toContainText('Reconnecting… try again in a moment');
		await expect(page.locator('[data-screen="G-16"]')).toBeVisible();
		await page.context().setOffline(false);
		await expect(add).not.toHaveAttribute('aria-disabled', 'true', { timeout: 15_000 });
	});

	// The PR's frames: PLAYLIST_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the sheet at 390 and 320, and nothing to add', async ({ world }) => {
		const dir = process.env.PLAYLIST_SHOTS;
		test.skip(!dir, 'PLAYLIST_SHOTS not set');
		const { page } = await roadTrip(world, 'Sam');
		await page.evaluate(() => document.fonts.load('700 30px "Encore Sign"').then(() => undefined));
		await open(page);
		await expect(page.getByRole('button', { name: 'Add 3 songs' })).toBeVisible();
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/default-390.png` });
		await page.setViewportSize({ width: 320, height: 640 });
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/default-320.png` });
		await page.setViewportSize({ width: 390, height: 844 });
		await page.getByRole('button', { name: 'Add 3 songs' }).click();
		await expect(page.locator(TOAST)).toContainText('3 added from Road trip');
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/added-390.png` });
		await open(page);
		await expect(page.getByRole('button', { name: 'Nothing to add' })).toBeVisible();
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/nothing-390.png` });
	});
});
