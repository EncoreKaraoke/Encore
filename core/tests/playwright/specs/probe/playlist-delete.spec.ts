// ENC-PL-117 (G-17; D-08, AR-30, AR-34): Delete playlist on a real build, previewed (DL-BLD-58).
// shortcut: no fixtures run in this build, so `?at=theo` parity and `quality(page)` (AT-02, AT-04) land with the
// fixture-backed probes.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { toast } from '../../world/toast';

const DIALOG = '[data-region="confirm"]';
const TOAST = '[data-sonner-toast][data-removed="false"]';
const LINES = '[data-region="playlists"] a';

/** `name` has Maybe one day, Shower songs and Road trip (newest first on G-12); returns Maybe one day's id. */
async function three(world: World, name: string) {
	const page = await world.openPhone(name);
	const make = async (n: string) =>
		(
			(await page.request.post('/api/me/playlists', { data: { name: n } }).then((r) => r.json())) as {
				data: { id: string };
			}
		).data.id;
	const maybe = await make('Maybe one day');
	await make('Shower songs');
	await make('Road trip');
	return { page, maybe };
}
const openConfirm = async (page: Page) => {
	await page.getByRole('button', { name: 'Delete playlist' }).click();
	await expect(page.getByRole('alertdialog')).toBeVisible();
};

test.describe('previewed', () => {
	test('G-17-AT-01, AT-03, AT-05, AT-07: at 320 and 130 % both buttons in view; no history entry; the alertdialog; Esc gives focus back', async ({
		world
	}) => {
		const { page, maybe } = await three(world, 'Sam');
		await page.setViewportSize({ width: 320, height: 640 });
		await page.goto(`/playlists/${maybe}`);
		await page.evaluate(() => (document.documentElement.dataset.text = '130'));
		await expect(page.getByRole('heading', { level: 1, name: 'Maybe one day' })).toBeVisible();
		const before = await page.evaluate(() => history.length);
		await openConfirm(page);
		expect(await page.evaluate(() => history.length)).toBe(before);
		const dialog = page.getByRole('alertdialog', { name: 'Delete Maybe one day?' });
		await expect(dialog).toContainText('The songs stay in the library.');
		await expect(dialog).not.toContainText('undo');
		await expect(page.getByRole('heading', { name: 'Delete Maybe one day?' })).toBeFocused();
		await expect(page.getByRole('button', { name: 'Delete it' })).toBeInViewport({ ratio: 1 });
		await expect(page.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
		await page.keyboard.press('Escape');
		await expect(page.locator(DIALOG)).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Delete playlist' })).toBeFocused();
		await expect(page).toHaveURL(new RegExp(`/playlists/${maybe}$`));
	});

	test('G-17-AT-06, AT-03: Delete it → My playlists without it, "Deleted Maybe one day" with Undo; Undo brings it back; Back never reopens it', async ({
		world
	}) => {
		const { page, maybe } = await three(world, 'Bo');
		await page.goto('/playlists');
		await expect(page.locator(LINES)).toHaveCount(3);
		const order = await page.locator(LINES).allInnerTexts();
		await page.getByRole('link', { name: 'Maybe one day, 0 songs' }).click();
		await expect(page.getByRole('heading', { level: 1, name: 'Maybe one day' })).toBeVisible();
		await openConfirm(page);
		await page.getByRole('button', { name: 'Delete it' }).click();
		await expect(page).toHaveURL(/\/playlists$/);
		await expect(page.locator(LINES)).toHaveCount(2);
		await expect(page.getByRole('heading', { level: 1, name: 'Your playlists' })).toBeFocused();
		const toast = page.locator(TOAST);
		await expect(toast).toContainText('Deleted Maybe one day');
		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect(page.locator(LINES)).toHaveCount(3);
		await expect(page.getByRole('link', { name: 'Maybe one day, 0 songs' })).toBeVisible();
		// Back at its old place, not at the top as a new list would be.
		expect(await page.locator(LINES).allInnerTexts()).toEqual(order);
		// The deleted list's entry was replaced: Back goes to the page before it, never to /playlists/{id}.
		await page.goBack();
		await expect(page).not.toHaveURL(new RegExp(`/playlists/${maybe}$`));
	});

	test('G-17 §11: deleted on another phone first, Delete it goes to My playlists with no toast', async ({ world }) => {
		const { page, maybe } = await three(world, 'Di');
		await page.goto(`/playlists/${maybe}`);
		await expect(page.getByRole('heading', { level: 1, name: 'Maybe one day' })).toBeVisible();
		// Another phone of yours deletes it first: the server forgets it, this page still shows it.
		expect((await page.request.delete(`/api/me/playlists/${maybe}`)).ok()).toBe(true);
		await openConfirm(page);
		await page.getByRole('button', { name: 'Delete it' }).click();
		await expect(page).toHaveURL(/\/playlists$/);
		await expect(page.locator(LINES)).toHaveCount(2);
		await expect(page.getByRole('heading', { level: 1, name: 'Your playlists' })).toBeFocused();
		await expect(page.locator(DIALOG)).toHaveCount(0);
		await expect(page.locator(TOAST)).toHaveCount(0);
	});

	test('#5029: deleted on another phone first, My playlists drops it even when its next read fails', async ({
		world
	}) => {
		const { page, maybe } = await three(world, 'Ed');
		// My playlists first, so the phone holds all three, then the list.
		await page.goto('/playlists');
		await expect(page.locator(LINES)).toHaveCount(3);
		await page.getByRole('link', { name: 'Maybe one day, 0 songs' }).click();
		await expect(page.getByRole('heading', { level: 1, name: 'Maybe one day' })).toBeVisible();
		expect((await page.request.delete(`/api/me/playlists/${maybe}`)).ok()).toBe(true);
		// My playlists' read after the move fails: what shows is what the phone held.
		await page.route(/\/api\/me\/playlists(\?.*)?$/, (route) =>
			route.request().method() === 'GET' ? route.fulfill({ status: 500, body: '' }) : route.continue()
		);
		await openConfirm(page);
		await page.getByRole('button', { name: 'Delete it' }).click();
		await expect(page).toHaveURL(/\/playlists$/);
		await expect(page.locator(LINES)).toHaveCount(2);
		await expect(page.getByRole('link', { name: 'Maybe one day, 0 songs' })).toHaveCount(0);
	});

	test('G-17-AT-08, AT-09: nothing moves at rest; offline, a tap on Delete playlist toasts its reason', async ({
		world
	}) => {
		const { page, maybe } = await three(world, 'Cy');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto(`/playlists/${maybe}`);
		await openConfirm(page);
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
		await page.getByRole('button', { name: 'Cancel' }).click();
		await page.context().setOffline(true);
		const del = page.getByRole('button', { name: 'Delete playlist' });
		// Lean P3 (#4958, #5008): it dims, and a tap toasts the reason and opens no confirm.
		await expect(del).toHaveAttribute('aria-disabled', 'true', { timeout: 6_000 });
		await del.click({ force: true });
		await expect(toast(page)).toContainText('Reconnecting… try again in a moment');
		await expect(page.getByRole('alertdialog')).toHaveCount(0);
		await page.context().setOffline(false);
	});

	// The PR's frames: PLAYLIST_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the confirm at 390 and 320, and the toast on My playlists', async ({ world }) => {
		const dir = process.env.PLAYLIST_SHOTS;
		test.skip(!dir, 'PLAYLIST_SHOTS not set');
		const { page, maybe } = await three(world, 'Sam');
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto(`/playlists/${maybe}`);
		await page.evaluate(() => document.fonts.load('700 30px "Encore Sign"').then(() => undefined));
		await openConfirm(page);
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/confirm-390.png` });
		await page.setViewportSize({ width: 320, height: 640 });
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/confirm-320.png` });
		await page.setViewportSize({ width: 390, height: 844 });
		await page.getByRole('button', { name: 'Delete it' }).click();
		await expect(page.locator(TOAST)).toContainText('Deleted Maybe one day');
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/deleted-390.png` });
	});
});
