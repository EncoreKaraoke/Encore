// ENC-ROOM-405 (C-05): TV look: behind the lyrics at /room/tv/behind on a real build, previewed (DL-BLD-58), in a real
// room. shortcut: AT-02's quality sweep and AT-04's parity land with the fixture-backed probes; AT-06 answers the PUT
// with a 500 here rather than through `?state=save-fails`, as C-02's probe does.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

const PAGE = '[data-screen="C-05"]';
const pictures = (page: Page) =>
	page.locator(PAGE).getByRole('group', { name: 'Behind the lyrics' }).getByRole('button');
const picture = (page: Page, name: string) =>
	page
		.locator(PAGE)
		.getByRole('group', { name: 'Behind the lyrics' })
		.getByRole('button', { name: new RegExp(name) });
const dim = (page: Page) => page.locator(PAGE).getByRole('switch', { name: /^Dim at late night/ });
const settingsOf = async (page: Page) =>
	((await (await page.request.get('/api/room/settings')).json()) as { data: Record<string, unknown> }).data;
const fail500 = (page: Page) =>
	page.route('**/api/room/settings', (route) =>
		route.request().method() === 'PUT'
			? route.fulfill({
					status: 500,
					contentType: 'application/json',
					body: JSON.stringify({ ok: false, code: 'internal', retryable: true })
				})
			: route.continue()
	);

async function openBehind(page: Page): Promise<void> {
	await page.goto('/room/tv/behind');
	await expect(page.getByRole('heading', { level: 1, name: 'Behind the lyrics' })).toBeVisible();
	await expect(pictures(page)).toHaveCount(3);
}

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('C-05-AT-05, §5: a new room reads Song colours and Dim on; Visualizer saves { tvBehind: viz } with ✓ and Saved on the TV', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await openBehind(sam);
		await expect(picture(sam, 'Song colours')).toHaveAttribute('aria-pressed', 'true');
		await expect(dim(sam)).toHaveAttribute('aria-checked', 'true');
		const put = sam.waitForRequest((r) => r.url().endsWith('/api/room/settings') && r.method() === 'PUT');
		await picture(sam, 'Visualizer').click();
		expect((await put).postDataJSON()).toEqual({ patch: { tvBehind: 'viz' } });
		// Shown at once and never back to the old picture while the answer and the room's echo land (AR-22).
		const unpressed = await picture(sam, 'Visualizer').evaluate(
			(b) =>
				new Promise<number>((done) => {
					let n = 0;
					const t = setInterval(() => (n += b.getAttribute('aria-pressed') === 'true' ? 0 : 1), 50);
					setTimeout(() => (clearInterval(t), done(n)), 1_000);
				})
		);
		expect(unpressed, 'Visualizer went back to unpressed after the tap').toBe(0);
		await expect(picture(sam, 'Visualizer')).toHaveAttribute('aria-pressed', 'true');
		await expect(picture(sam, 'Visualizer').locator('svg')).toHaveCount(1);
		await expect(picture(sam, 'Song colours')).toHaveAttribute('aria-pressed', 'false');
		await expect(sam.locator(PAGE).getByRole('status')).toContainText('Saved · on the TV now');
		await expect.poll(async () => (await settingsOf(sam)).tvBehind).toBe('viz');
		// Another phone's page follows the room (AR-16).
		const jo = await world.openPhone('Jo');
		await openBehind(jo);
		await expect(picture(jo, 'Visualizer')).toHaveAttribute('aria-pressed', 'true');
	});

	test('§11 double tap: One colour then Visualizer straight away never flashes back while both echoes land; another phone still moves it', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await openBehind(sam);
		await picture(sam, 'One colour').click();
		await picture(sam, 'Visualizer').click();
		const unpressed = await picture(sam, 'Visualizer').evaluate(
			(b) =>
				new Promise<number>((done) => {
					let n = 0;
					const t = setInterval(() => (n += b.getAttribute('aria-pressed') === 'true' ? 0 : 1), 25);
					setTimeout(() => (clearInterval(t), done(n)), 1_500);
				})
		);
		expect(unpressed, 'Visualizer flashed back to another picture').toBe(0);
		await expect.poll(async () => (await settingsOf(sam)).tvBehind).toBe('viz');
		// Held only until the room matched: a change from another phone afterwards shows here.
		const jo = await world.openPhone('Jo');
		expect((await jo.request.put('/api/room/settings', { data: { patch: { tvBehind: 'beat' } } })).ok()).toBe(true);
		await expect(picture(sam, 'Song colours')).toHaveAttribute('aria-pressed', 'true');
	});

	test('C-05-AT-06 (no fixture): a 500 puts the picture and the switch back, each with Couldn’t save', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await openBehind(sam);
		await fail500(sam);
		await picture(sam, 'One colour').click();
		const plate = sam.locator(`${PAGE} [data-region="behind-pictures"]`).getByRole('alert');
		await expect(plate).toContainText("Couldn't save");
		await expect(plate.getByRole('button', { name: 'Try again' })).toBeVisible();
		await expect(picture(sam, 'Song colours')).toHaveAttribute('aria-pressed', 'true');
		await dim(sam).click();
		await expect(sam.locator(PAGE).locator('.setr').getByRole('alert')).toContainText("Couldn't save");
		await expect(dim(sam)).toHaveAttribute('aria-checked', 'true');
		await sam.unroute('**/api/room/settings');
		// Try again sends it once more and lands.
		await plate.getByRole('button', { name: 'Try again' }).click();
		await expect(picture(sam, 'One colour')).toHaveAttribute('aria-pressed', 'true');
		await expect.poll(async () => (await settingsOf(sam)).tvBehind).toBe('one');
	});

	test('C-05-AT-03, AT-09: Tab reaches the three pictures then the switch; Space toggles it; Back from the page is /room', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await sam.goto('/room');
		await sam.goto('/room/tv/behind');
		await expect(pictures(sam)).toHaveCount(3);
		await picture(sam, 'Song colours').focus();
		await sam.keyboard.press('Tab');
		await expect(picture(sam, 'One colour')).toBeFocused();
		await sam.keyboard.press('Tab');
		await expect(picture(sam, 'Visualizer')).toBeFocused();
		await sam.keyboard.press('Tab');
		await expect(dim(sam)).toBeFocused();
		await sam.keyboard.press('Space');
		await expect(dim(sam)).toHaveAttribute('aria-checked', 'false');
		await expect.poll(async () => (await settingsOf(sam)).tvDimLate).toBe(false);
		// Saves add no history entry: one Back is the hub.
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room$/);
	});

	test('C-05-AT-07: with settings locked the plate shows and all four controls are off; AT-08: offline, the same', async ({
		world
	}) => {
		const alex = await world.openPhone('Alex');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: ['settings'], all: false } })).ok()).toBe(
			true
		);
		const sam = await world.openPhone('Sam');
		await openBehind(sam);
		await expect(sam.locator(`${PAGE} [data-region="lock-plate"]`)).toContainText('Alex is the host');
		for (const b of await pictures(sam).all()) await expect(b).toBeDisabled();
		await expect(dim(sam)).toBeDisabled();
		// Offline (the host's own page, unlocked for them): every control waits.
		await openBehind(alex);
		await expect(picture(alex, 'One colour')).toBeEnabled();
		await alex.context().setOffline(true);
		for (const b of await pictures(alex).all()) await expect(b).toBeDisabled();
		await expect(dim(alex)).toBeDisabled();
		await alex.context().setOffline(false);
	});

	test('C-05-AT-01: at 320 with 130 % text the first picture is in view and the switch is reachable', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await sam.setViewportSize({ width: 320, height: 640 });
		await openBehind(sam);
		await sam.evaluate(() => (document.documentElement.style.fontSize = '130%'));
		await expect(picture(sam, 'Song colours')).toBeInViewport();
		await dim(sam).scrollIntoViewIfNeeded();
		await expect(dim(sam)).toBeInViewport();
		expect(await sam.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	});

	test('C-05-AT-10: at peak the pressed Song colours picture runs the one infinite animation; with reduced motion none; at late none', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const infinite = () =>
			sam.evaluate(
				() =>
					document
						.getAnimations()
						.filter((a) => (a.effect as KeyframeEffect | null)?.getComputedTiming().iterations === Infinity).length
			);
		expect((await sam.request.put('/api/room/phase', { data: { phase: 'peak' } })).ok()).toBe(true);
		await openBehind(sam);
		await expect.poll(infinite).toBe(1);
		await sam.emulateMedia({ reducedMotion: 'reduce' });
		await expect.poll(infinite).toBe(0);
		await sam.emulateMedia({ reducedMotion: 'no-preference' });
		await expect.poll(infinite).toBe(1);
		expect((await sam.request.put('/api/room/phase', { data: { phase: 'late' } })).ok()).toBe(true);
		await expect.poll(infinite).toBe(0);
	});

	// The PR's frames: BEHIND_SHOTS=<dir> writes them; any other run skips this.
	test('frames: C-05 at 390 and 320', async ({ world }) => {
		const dir = process.env.BEHIND_SHOTS;
		test.skip(!dir, 'BEHIND_SHOTS unset');
		const sam = await world.openPhone('Sam');
		for (const width of [390, 320]) {
			await sam.setViewportSize({ width, height: 844 });
			await openBehind(sam);
			await sam.screenshot({ path: `${dir}/c05-${width}.png` });
		}
		await picture(sam, 'Visualizer').click();
		await expect(sam.locator(PAGE).getByRole('status')).toContainText('Saved');
		await sam.screenshot({ path: `${dir}/c05-viz-320.png` });
	});
});
