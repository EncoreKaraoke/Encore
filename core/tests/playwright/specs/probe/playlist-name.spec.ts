// ENC-PL-114 (G-14; D-08, AR-32): New playlist and Rename on a real build, previewed (DL-BLD-58).
// shortcut: no fixtures run in this build, so `?at=theo` parity (AT-02, AT-04) lands with the fixture-backed probes;
// song mode (AT-07) is probed from G-15, in playlist-save.spec.ts.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

const SHEET = '[data-screen="G-14"]';
const TOAST = '[data-sonner-toast][data-removed="false"]';
const openNew = async (page: Page) => {
	await page.goto('/playlists');
	await page.getByRole('button', { name: 'New playlist' }).click();
	await expect(page.locator(SHEET)).toBeVisible();
};
// ENC-NGYOU-002: Rename is in the playlist page's header ⋯.
const openRename = async (page: Page) => {
	await page.locator('[data-region="page-header"] [data-more]').click();
	await page.getByRole('menu').getByRole('menuitem', { name: 'Rename' }).click();
};

test.describe('previewed', () => {
	test('G-14-AT-01, AT-05, AT-11: at 320 Create is in view; an empty name is the error plate; 24 is the cap', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.setViewportSize({ width: 320, height: 640 });
		await page.goto('/playlists');
		await page.getByRole('button', { name: 'New playlist' }).click();
		const create = page.getByRole('button', { name: 'Create playlist' });
		await expect(create).toBeInViewport({ ratio: 1 });
		const field = page.getByRole('textbox', { name: 'Name' });
		expect(Number.parseFloat(await field.evaluate((e) => getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
		await field.fill('   ');
		await create.click();
		const plate = page.getByRole('alert');
		await expect(plate).toContainText('Give it a name');
		await expect(field).toHaveAttribute('aria-invalid', 'true');
		await expect(field).toBeFocused();
		// Typing clears the error; a 25th character is refused.
		await field.pressSequentially('W'.repeat(25));
		await expect(plate).toHaveCount(0);
		expect((await field.inputValue()).length).toBe(24);
	});

	test('G-14-AT-06, AT-03: the Warm-ups chip fills the field; Enter makes it, opens it in the sheet’s place; Back is My playlists', async ({
		world
	}) => {
		const page = await world.openPhone('Bo');
		await openNew(page);
		await page.getByRole('button', { name: 'Warm-ups' }).click();
		const field = page.getByRole('textbox', { name: 'Name' });
		await expect(field).toHaveValue('Warm-ups');
		await expect(field).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL(/\/playlists\/[^/]+$/);
		await expect(page.locator(TOAST)).toContainText('Made Warm-ups');
		await expect(page.getByRole('heading', { level: 1, name: 'Warm-ups' })).toBeVisible();
		await expect(page.locator(SHEET)).toHaveCount(0);
		await page.goBack();
		await expect(page).toHaveURL(/\/playlists$/);
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page.getByRole('link', { name: 'Warm-ups, 0 songs' })).toBeVisible();
	});

	test('G-14-AT-03, AT-09, AT-10: heading focused; Tab order; Esc and Back close it on /playlists, focus back on the opener; still at rest', async ({
		world
	}) => {
		const page = await world.openPhone('Cy');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await openNew(page);
		await expect(page.getByRole('heading', { level: 2, name: 'New playlist' })).toBeFocused();
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
		const names: string[] = [];
		for (let i = 0; i < 7; i++) {
			await page.keyboard.press('Tab');
			names.push(
				await page.evaluate(() => {
					const a = document.activeElement as HTMLElement | null;
					return a?.getAttribute('aria-label') || a?.id || a?.textContent?.trim() || '';
				})
			);
		}
		expect(names.slice(1)).toEqual(['plname', 'Go-tos', 'Warm-ups', 'With Priya', 'Big nights', 'Create playlist']);
		await page.keyboard.press('Escape');
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page).toHaveURL(/\/playlists$/);
		await expect(page.getByRole('button', { name: 'New playlist' })).toBeFocused();
		// Back closes it too, on the same URL, and Forward doesn't bring a made list's sheet back.
		await page.getByRole('button', { name: 'New playlist' }).click();
		await expect(page.locator(SHEET)).toBeVisible();
		await page.goBack();
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page).toHaveURL(/\/playlists$/);
	});

	test('wide (spot-playlists, spot-playlist-name): flat rows; New playlist is a centre page; Create takes its entry', async ({
		world
	}) => {
		const page = await world.openPhone('Wy');
		await page.setViewportSize({ width: 1180, height: 820 });
		await page.request.post('/api/me/playlists', { data: { name: 'Road trip' } });
		await page.goto('/playlists');
		const line = page.getByRole('link', { name: 'Road trip, 0 songs' });
		await expect(line).toHaveClass(/flat/);
		await expect(line.locator('.stack')).toHaveCount(0);
		await page.getByRole('button', { name: 'New playlist' }).click();
		await expect(page).toHaveURL(/\/playlists\/new$/);
		await expect(page.getByRole('heading', { level: 1, name: 'New playlist' })).toBeVisible();
		await expect(page.locator(`${SHEET}[data-region="name-page"]`)).toBeVisible();
		// Back is where it came from.
		await page.getByRole('button', { name: 'Back' }).first().click();
		await expect(page).toHaveURL(/\/playlists$/);
		await page.getByRole('button', { name: 'New playlist' }).click();
		await page.getByRole('textbox', { name: 'Name' }).fill('Go-tos');
		await page.getByRole('button', { name: 'Create playlist' }).click();
		await expect(page).toHaveURL(/\/playlists\/[^/]+$/);
		await expect(page).not.toHaveURL(/\/new$/);
		await expect(page.locator(TOAST)).toContainText('Made Go-tos');
		// The made list took the page's entry: Back is Playlists, never New playlist again.
		await page.goBack();
		await expect(page).toHaveURL(/\/playlists$/);
		await expect(page.getByRole('link', { name: 'Go-tos, 0 songs' })).toBeVisible();
	});

	test('wide (spot-playlist-name): Rename is a centre page at /rename; Save returns to the list, renamed', async ({
		world
	}) => {
		const page = await world.openPhone('Xa');
		await page.setViewportSize({ width: 820, height: 1180 });
		const made = (await page.request
			.post('/api/me/playlists', { data: { name: 'Road trip' } })
			.then((r) => r.json())) as { data: { id: string } };
		await page.goto(`/playlists/${made.data.id}`);
		// spot-playlist: the compact header names the list beside Back.
		await expect(page.locator('[data-region="page-header"] h1')).toHaveText('Road trip');
		// The ⋯ is Playlist options (spot-playlist-menu); its Rename goes over the playlist, not over Options.
		await page.locator('[data-region="page-header"] [data-more]').click();
		await page.getByRole('button', { name: 'Rename' }).click();
		await expect(page).toHaveURL(new RegExp(`/playlists/${made.data.id}/rename$`));
		await expect(page.getByRole('heading', { level: 1, name: 'Rename playlist' })).toBeVisible();
		const field = page.getByRole('textbox', { name: 'Name' });
		await expect(field).toHaveValue('Road trip');
		await field.fill('Road trip 2');
		await page.getByRole('button', { name: 'Save name' }).click();
		await expect(page.locator(TOAST)).toContainText('Renamed to Road trip 2');
		await expect(page).toHaveURL(new RegExp(`/playlists/${made.data.id}$`));
		await expect(page.getByRole('heading', { level: 1, name: 'Road trip 2' })).toBeVisible();
		// Neither Rename nor Options is left before it: Back leaves the playlist.
		await page.goBack();
		await expect(page).not.toHaveURL(/\/playlists\//);
	});

	test('wide, cold (spot-playlist-name): a loaded /playlists/new has Back to Playlists', async ({ world }) => {
		const page = await world.openPhone('Yu');
		await page.setViewportSize({ width: 1180, height: 820 });
		await page.goto('/playlists/new');
		await expect(page.getByRole('heading', { level: 1, name: 'New playlist' })).toBeVisible();
		await page.getByRole('button', { name: 'Back' }).first().click();
		await expect(page).toHaveURL(/\/playlists$/);
	});

	test('G-14-AT-08: Rename Road trip to Road trip 2: the toast, the page’s heading, and My playlists', async ({
		world
	}) => {
		const page = await world.openPhone('Di');
		const made = (await page.request
			.post('/api/me/playlists', { data: { name: 'Road trip' } })
			.then((r) => r.json())) as { data: { id: string } };
		await page.goto(`/playlists/${made.data.id}`);
		await openRename(page);
		await expect(page.getByRole('heading', { level: 2, name: 'Rename playlist' })).toBeVisible();
		const field = page.getByRole('textbox', { name: 'Name' });
		await expect(field).toHaveValue('Road trip');
		await expect(page.getByRole('button', { name: 'Warm-ups' })).toHaveCount(0);
		await field.fill('Road trip 2');
		await page.getByRole('button', { name: 'Save name' }).click();
		await expect(page.locator(TOAST)).toContainText('Renamed to Road trip 2');
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(page).toHaveURL(new RegExp(`/playlists/${made.data.id}$`));
		await expect(page.getByRole('heading', { level: 1, name: 'Road trip 2' })).toBeVisible();
		await page.getByRole('button', { name: 'Back' }).first().click();
		await expect(page.getByRole('link', { name: 'Road trip 2, 0 songs' })).toBeVisible();
	});

	test('G-14 §6 (#2632 review): Back while Create saves stays where Back went; the list is made, nothing navigates later', async ({
		world
	}) => {
		const page = await world.openPhone('Fay');
		await openNew(page);
		// Hold the create long enough to press Back first.
		await page.route('**/api/me/playlists', async (r) => {
			if (r.request().method() !== 'POST') return r.continue();
			await new Promise((done) => setTimeout(done, 1_500));
			await r.continue();
		});
		await page.getByRole('textbox', { name: 'Name' }).fill('Duets');
		const made = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/me/playlists'));
		await page.getByRole('button', { name: 'Create playlist' }).click();
		await page.goBack();
		await expect(page.locator(SHEET)).toHaveCount(0);
		await made;
		await expect(page.locator(TOAST)).toContainText('Made Duets');
		await page.waitForTimeout(500);
		await expect(page).toHaveURL(/\/playlists$/);
		// Nothing left waiting for a later Back: the next one is the page before, not the new list.
		await page.goBack();
		await expect(page).not.toHaveURL(/\/playlists\/[^/]+$/);
	});

	test('G-14 §7 (#2632 review): Rename still starts from the name when reading the list fails', async ({ world }) => {
		const page = await world.openPhone('Gus');
		const made = (await page.request
			.post('/api/me/playlists', { data: { name: 'Road trip' } })
			.then((r) => r.json())) as { data: { id: string } };
		await page.goto(`/playlists/${made.data.id}`);
		await expect(page.getByRole('heading', { level: 1, name: 'Road trip' })).toBeVisible();
		await page.route(`**/api/me/playlists/${made.data.id}`, (r) => r.abort());
		await openRename(page);
		await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Road trip');
	});

	test('G-14 §5: offline, Create waits with its reason', async ({ world }) => {
		const page = await world.openPhone('Ed');
		await openNew(page);
		await page.context().setOffline(true);
		const create = page.getByRole('button', { name: 'Create playlist' });
		await expect(create).toBeDisabled({ timeout: 6_000 });
		const reason = await create.getAttribute('aria-describedby');
		// S-01 §6 (#4983): the tap's toast is its reason, with no line beside it.
		await expect(page.locator(`[id="${reason}"]`)).toHaveText('Reconnecting… try again in a moment');
		await page.context().setOffline(false);
		await expect(create).toBeEnabled({ timeout: 15_000 });
	});

	// The PR's frames: PLAYLIST_SHOTS=<dir> writes them; any other run skips this.
	test('frames: new, the error plate and rename, at 390 and 320', async ({ world }) => {
		const dir = process.env.PLAYLIST_SHOTS;
		test.skip(!dir, 'PLAYLIST_SHOTS not set');
		const page = await world.openPhone('Sam');
		await page.setViewportSize({ width: 390, height: 844 });
		await openNew(page);
		await page.evaluate(() => document.fonts.load('700 30px "Encore Sign"').then(() => undefined));
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/new-390.png` });
		await page.getByRole('button', { name: 'Create playlist' }).click();
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/error-390.png` });
		await page.setViewportSize({ width: 320, height: 640 });
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/new-320.png` });
		await page.setViewportSize({ width: 390, height: 844 });
		const made = (await page.request
			.post('/api/me/playlists', { data: { name: 'Road trip' } })
			.then((r) => r.json())) as { data: { id: string } };
		await page.goto(`/playlists/${made.data.id}`);
		await openRename(page);
		await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Road trip');
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${dir}/rename-390.png` });
	});
});
