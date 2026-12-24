// ENC-PL-117, ENC-NGYOU-002 (G-17; D-08, AR-30, AR-34, AT-YOU-05): Delete playlist on a real build, previewed
// (DL-BLD-58): the header ⋯ › Delete playlist, then the alert.
// shortcut: no fixtures run in this build, so `?at=theo` parity and `quality(page)` (AT-02, AT-04) land with the
// fixture-backed probes.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';

const DIALOG = '[data-region="confirm"]';
const TOAST = '[data-sonner-toast][data-removed="false"]';
const LINES = '[data-region="playlists"] a';
const MORE = '[data-region="page-header"] [data-more]';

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
	await page.locator(MORE).click();
	await page.getByRole('menuitem', { name: 'Delete playlist' }).click();
	await expect(page.getByRole('alertdialog')).toBeVisible();
};
const yes = (page: Page) => page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true });

test.describe('previewed', () => {
	test('G-17-AT-01, AT-03, AT-05, AT-07: at 320 both buttons in view; no history entry; the alert; Esc gives focus back', async ({
		world
	}) => {
		const { page, maybe } = await three(world, 'Sam');
		await page.setViewportSize({ width: 320, height: 640 });
		await page.goto(`/playlists/${maybe}`);
		await expect(page.getByRole('heading', { level: 1, name: 'Maybe one day' })).toBeVisible();
		const before = await page.evaluate(() => history.length);
		await openConfirm(page);
		expect(await page.evaluate(() => history.length)).toBe(before);
		const dialog = page.getByRole('alertdialog', { name: 'Delete Maybe one day?' });
		await expect(dialog).toContainText('0 songs. Songs already in the line stay.');
		await expect(yes(page)).toBeInViewport({ ratio: 1 });
		await expect(page.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
		await page.keyboard.press('Escape');
		await expect(page.locator(DIALOG)).toHaveCount(0);
		await expect(page.locator(MORE)).toBeFocused();
		await expect(page).toHaveURL(new RegExp(`/playlists/${maybe}$`));
	});

	test('G-17-AT-06, AT-03: Delete → Playlists without it, "Deleted Maybe one day" with Undo; Undo brings it back; Back never reopens it', async ({
		world
	}) => {
		const { page, maybe } = await three(world, 'Bo');
		await page.goto('/playlists');
		await expect(page.locator(LINES)).toHaveCount(3);
		const order = await page.locator(LINES).allInnerTexts();
		await page.getByRole('link', { name: 'Maybe one day, 0 songs' }).click();
		await expect(page.getByRole('heading', { level: 1, name: 'Maybe one day' })).toBeVisible();
		await openConfirm(page);
		await yes(page).click();
		await expect(page).toHaveURL(/\/playlists$/);
		await expect(page.locator(LINES)).toHaveCount(2);
		await expect(page.getByRole('heading', { level: 1, name: 'Playlists' })).toBeFocused();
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

	test('G-17 §11: deleted on another phone first, Delete goes to Playlists with no toast', async ({ world }) => {
		const { page, maybe } = await three(world, 'Di');
		await page.goto(`/playlists/${maybe}`);
		await expect(page.getByRole('heading', { level: 1, name: 'Maybe one day' })).toBeVisible();
		// Another phone of yours deletes it first: the server forgets it, this page still shows it.
		expect((await page.request.delete(`/api/me/playlists/${maybe}`)).ok()).toBe(true);
		await openConfirm(page);
		await yes(page).click();
		await expect(page).toHaveURL(/\/playlists$/);
		await expect(page.locator(LINES)).toHaveCount(2);
		await expect(page.getByRole('heading', { level: 1, name: 'Playlists' })).toBeFocused();
		await expect(page.locator(DIALOG)).toHaveCount(0);
		await expect(page.locator(TOAST)).toHaveCount(0);
	});

	test('#5029: deleted on another phone first, Playlists drops it even when its next read fails', async ({ world }) => {
		const { page, maybe } = await three(world, 'Ed');
		// Playlists first, so the phone holds all three, then the list.
		await page.goto('/playlists');
		await expect(page.locator(LINES)).toHaveCount(3);
		await page.getByRole('link', { name: 'Maybe one day, 0 songs' }).click();
		await expect(page.getByRole('heading', { level: 1, name: 'Maybe one day' })).toBeVisible();
		expect((await page.request.delete(`/api/me/playlists/${maybe}`)).ok()).toBe(true);
		// Playlists' read after the move fails: what shows is what the phone held.
		await page.route(/\/api\/me\/playlists(\?.*)?$/, (route) =>
			route.request().method() === 'GET' ? route.fulfill({ status: 500, body: '' }) : route.continue()
		);
		await openConfirm(page);
		await yes(page).click();
		await expect(page).toHaveURL(/\/playlists$/);
		await expect(page.locator(LINES)).toHaveCount(2);
		await expect(page.getByRole('link', { name: 'Maybe one day, 0 songs' })).toHaveCount(0);
	});

	test('G-17-AT-08, AT-09: nothing moves at rest; offline, Delete playlist waits in the menu with its reason', async ({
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
		await expect(page.locator('[data-song-row], [data-region="songs"]').first()).toBeVisible();
		await expect
			.poll(
				async () => {
					await page.locator(MORE).click();
					const item = page.getByRole('menuitem', { name: /Delete playlist/ });
					const off = await item.getAttribute('aria-disabled');
					await page.keyboard.press('Escape');
					return off;
				},
				{ timeout: 6_000 }
			)
			.toBe('true');
		await page.context().setOffline(false);
	});
});
