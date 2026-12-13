// ENC-PL-112 (G-12; D-08, AR-04, AR-23c): My playlists on a real build, previewed (DL-BLD-58).
// shortcut: no fixtures run in this build, so the `?at=theo` lists and states (AT-02, AT-05, AT-06's fixtures) land
// with the fixture-backed probes and parity; G-13 (AT-03, AT-04) and G-14 (New playlist's sheet) aren't built yet.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { toast } from '../../world/toast';

const LIST = '[data-region="playlists"]';
const make = async (page: Page, name: string) =>
	expect((await page.request.post('/api/me/playlists', { data: { name } })).ok()).toBe(true);

test.describe('previewed', () => {
	test('G-12-AT-06, AT-01: a first-time guest gets the empty box with New playlist in view at 320 and 130 %', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.setViewportSize({ width: 320, height: 640 });
		await page.goto('/playlists');
		await page.evaluate(() => (document.documentElement.dataset.text = '130'));
		await expect(page.locator(LIST)).toContainText('No playlists yet');
		await expect(page.locator(LIST).getByRole('button', { name: 'New playlist' })).toBeInViewport({ ratio: 1 });
		await expect(page.locator('[data-region="footnote"]')).toContainText('Tonight only');
		// #4964 (DL-BLD-191): the line bolds Save to playlist, and Keep goes straight to the account page.
		await expect(page.locator(`${LIST} .empty b`)).toHaveText('Save to playlist');
		await expect(
			page.locator('[data-region="footnote"]').getByRole('link', { name: 'Keep for next time' })
		).toHaveAttribute('href', /\/you\/account$/);
	});

	test('G-12-AT-10, AT-07: each line is named by name and count, art hidden; Tab goes the lines, New playlist, Keep', async ({
		world
	}) => {
		const page = await world.openPhone('Bo');
		await make(page, 'Road trip');
		await make(page, 'Shower songs');
		await page.goto('/playlists');
		const lines = page.locator(`${LIST} a`);
		await expect(lines).toHaveCount(2);
		// Newest change first (D-08).
		await expect(lines.nth(0)).toHaveAccessibleName('Shower songs, 0 songs');
		await expect(lines.nth(1)).toHaveAccessibleName('Road trip, 0 songs');
		await expect(lines.nth(0)).toHaveAttribute('href', /\/playlists\/.+/);
		await expect(lines.nth(0).locator('.stack')).toHaveAttribute('aria-hidden', 'true');
		await page.getByRole('heading', { level: 1, name: 'Your playlists' }).focus();
		await page.keyboard.press('Tab');
		await expect(lines.nth(0)).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(lines.nth(1)).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(page.getByRole('button', { name: 'New playlist' })).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(page.getByRole('link', { name: 'Keep for next time' })).toBeFocused();
	});

	test('#4238: opening a playlist focuses its heading, and Back focuses "Your playlists"', async ({ world }) => {
		const page = await world.openPhone('Bo');
		await make(page, 'Road trip');
		await page.goto('/playlists');
		await page.locator(`${LIST} a`).first().click();
		await expect(page).toHaveURL(/\/playlists\/.+/);
		await expect(page.getByRole('heading', { level: 1, name: 'Road trip' })).toBeFocused();
		await page.goBack();
		await expect(page.getByRole('heading', { level: 1, name: 'Your playlists' })).toBeFocused();
	});

	test('G-12-AT-09, AT-08: offline, the lists saved on this phone still show and New playlist waits; nothing animates', async ({
		world
	}) => {
		const page = await world.openPhone('Cy');
		await make(page, 'Road trip');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/playlists');
		await expect(page.locator(`${LIST} a`)).toHaveCount(1);
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
		// The tap's reason is a chunk loaded on the tap: offline it comes from the service worker, as on a phone that has
		// been here before (offline-load's installed phone).
		await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
		await page.reload();
		await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker?.controller), { timeout: 10_000 }).toBe(true);
		await expect(page.locator(`${LIST} a`)).toHaveCount(1);
		await page.context().setOffline(true);
		const add = page.getByRole('button', { name: 'New playlist' });
		// Lean P3 (#4958): it dims, stays focusable, and a tap toasts the reason instead of a line beside it.
		await expect(add).toHaveAttribute('aria-disabled', 'true', { timeout: 6_000 });
		// aria-disabled reads as not enabled to Playwright; a person can still tap it (flow/offline's way).
		await add.click({ force: true });
		await expect(toast(page)).toContainText('Reconnecting… try again in a moment');
		await expect(page.locator('[data-region="footnote"]')).toContainText('Saved on this phone');
		await expect(page.locator('[data-region="footnote"]')).not.toContainText("Changes wait until you're back.");
		await expect(page.locator(`${LIST} a`)).toHaveCount(1);
		// The phone kept a copy (AR-04).
		expect(await page.evaluate(() => localStorage.getItem('enc.playlists.v1'))).toContain('Road trip');
		await page.context().setOffline(false);
		await expect(add).not.toHaveAttribute('aria-disabled', 'true', { timeout: 15_000 });
	});

	test("G-12 §7 (#2579 review): another person's copy on this phone never shows, even when the read fails", async ({
		world
	}) => {
		const page = await world.openPhone('Di');
		// The last person on this phone left their lists here, and this read fails.
		await page.evaluate(() =>
			localStorage.setItem(
				'enc.playlists.v1',
				JSON.stringify({
					owner: 'someone-else',
					lists: [{ id: 'x', name: 'Not yours', count: 1, readyCount: 1, updatedAt: '', preview: [] }]
				})
			)
		);
		await page.route(/\/api\/me\/playlists(\?|$)/, (r) => r.abort());
		await page.goto('/playlists');
		await expect(page.locator(LIST)).toContainText("Your playlists didn't load");
		await expect(page.getByText('Not yours')).toHaveCount(0);
		expect(await page.evaluate(() => localStorage.getItem('enc.playlists.v1'))).toBeNull();
	});

	test("G-12 §7 (#2579 review): someone else on the same phone: the last guest's copy is gone and never shows", async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await make(page, "Sam's songs");
		await page.goto('/playlists');
		await expect(page.locator(`${LIST} a`)).toHaveCount(1);
		// Saved as Sam's once the phone knows who it is (`me` can land after the first read).
		await expect.poll(() => page.evaluate(() => localStorage.getItem('enc.playlists.v1'))).toContain("Sam's songs");
		// Another guest on this phone: a fresh session, the same localStorage.
		await page.context().clearCookies();
		await world.joinAs(page, 'Bo');
		// Gone at the first snapshot, on any page, before My playlists is opened.
		await page.goto('/');
		await expect.poll(() => page.evaluate(() => localStorage.getItem('enc.playlists.v1'))).toBeNull();
		await page.goto('/playlists');
		await expect(page.locator(LIST)).toContainText('No playlists yet');
		await expect(page.getByText("Sam's songs")).toHaveCount(0);
		expect(await page.evaluate(() => localStorage.getItem('enc.playlists.v1'))).not.toContain("Sam's songs");
	});

	test('G-12 §7: before the phone knows who it is (no snapshot yet), offline, the lists saved on it still show', async ({
		world
	}) => {
		const page = await world.openPhone('Flo');
		await make(page, 'Road trip');
		await page.goto('/playlists');
		await expect(page.locator(`${LIST} a`)).toHaveCount(1);
		await expect.poll(() => page.evaluate(() => localStorage.getItem('enc.playlists.v1'))).toContain('Road trip');
		// Next load, as a cold load offline: the browser says offline, the socket never answers (so no snapshot names
		// `me`), and the read fails.
		await page.routeWebSocket(/\/ws/, () => {});
		await page.route(/\/api\/me\/playlists(\?|$)/, (r) => r.abort());
		await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
		await page.reload();
		await expect(page.locator(`${LIST} a`)).toHaveAccessibleName('Road trip, 0 songs');
		await expect(page.getByText("Your playlists didn't load")).toHaveCount(0);
	});

	test("G-12 §7 (#2645 review): Jo leaves, Kit joins on the same phone; before Kit's first snapshot, offline, none of Jo's lists show", async ({
		world
	}) => {
		const page = await world.openPhone('Jo');
		await make(page, 'Jo secret');
		await page.goto('/playlists');
		await expect(page.locator(`${LIST} a`)).toHaveCount(1);
		await expect.poll(() => page.evaluate(() => localStorage.getItem('enc.playlist.owner.v1'))).not.toBeNull();
		await expect.poll(() => page.evaluate(() => localStorage.getItem('enc.playlists.v1'))).toContain('Jo secret');
		const jo = await page.evaluate(() => localStorage.getItem('enc.playlist.owner.v1'));
		expect((await page.request.post('/api/room/leave')).ok()).toBe(true);
		await page.context().clearCookies();
		// Kit joins on the same page; the join itself forgets Jo's copies and who the phone was. Kit's own first
		// snapshot (sent whole since #3931) may already name Kit as the owner, never Jo.
		await world.joinAs(page, 'Kit');
		expect(await page.evaluate(() => localStorage.getItem('enc.playlist.owner.v1'))).not.toBe(jo);
		expect(await page.evaluate(() => localStorage.getItem('enc.playlists.v1'))).toBeNull();
		// Then a cold load offline before any snapshot: the socket held, the read failing, the browser offline.
		await page.routeWebSocket(/\/ws/, () => {});
		await page.route(/\/api\/me\/playlists(\?|$)/, (r) => r.abort());
		await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
		await page.goto('/playlists');
		await expect(page.getByText("Your playlists didn't load")).toBeVisible();
		await expect(page.getByText('Jo secret')).toHaveCount(0);
	});

	test('G-12 §7 (#2645 review): online, before the first snapshot, the last owner is not guessed at', async ({
		world
	}) => {
		const page = await world.openPhone('Gwen');
		await make(page, 'Road trip');
		await page.goto('/playlists');
		await expect.poll(() => page.evaluate(() => localStorage.getItem('enc.playlists.v1'))).toContain('Road trip');
		// Online, the socket never answers and the read fails: the phone doesn't know who it is, so it shows nothing saved.
		await page.routeWebSocket(/\/ws/, () => {});
		await page.route(/\/api\/me\/playlists(\?|$)/, (r) => r.abort());
		await page.reload();
		await expect(page.getByText("Your playlists didn't load")).toBeVisible();
		await expect(page.locator(`${LIST} a`)).toHaveCount(0);
	});

	test('G-12 §7: the lists are read again when the page shows again', async ({ world }) => {
		const page = await world.openPhone('Eve');
		await page.goto('/playlists');
		await expect(page.locator(LIST)).toContainText('No playlists yet');
		await make(page, 'Made elsewhere');
		await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
		await expect(page.locator(`${LIST} a`)).toHaveAccessibleName('Made elsewhere, 0 songs');
	});

	// The PR's frames: PLAYLIST_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the lists and the empty box at 390 and 320', async ({ world }) => {
		const dir = process.env.PLAYLIST_SHOTS;
		test.skip(!dir, 'PLAYLIST_SHOTS not set');
		const page = await world.openPhone('Sam');
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/playlists');
		await expect(page.locator(LIST)).toContainText('No playlists yet');
		await page.evaluate(() => document.fonts.load('700 30px "Encore Sign"').then(() => undefined));
		await page.screenshot({ path: `${dir}/empty-390.png` });
		for (const n of ['Road trip', 'Shower songs', "Bartholomew's belters ok"]) await make(page, n);
		await page.reload();
		await expect(page.locator(`${LIST} a`)).toHaveCount(3);
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/lists-390.png` });
		await page.setViewportSize({ width: 320, height: 640 });
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/lists-320.png` });
	});
});
