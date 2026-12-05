// ENC-ROOM-406 (C-06): TV look: on screen at /room/tv/screen on a real build, previewed (DL-BLD-58), in a real room.
// shortcut: AT-02's quality sweep, AT-04's parity and AT-10's motion count land with the fixture-backed probes; AT-07
// answers the PUT with a 500 here rather than through `?state=save-fails`, as C-02's probe does.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

const PAGE = '[data-screen="C-06"]';
const PREVIEW = `${PAGE} [data-region="tv-preview"]`;
const pill = (page: Page, name: string) => page.locator(`${PREVIEW} [data-pill="${name}"]`);
const toggle = (page: Page, name: string) => page.locator(PAGE).getByRole('switch', { name: new RegExp(`^${name}`) });
const option = (page: Page, row: string, name: string) =>
	page.locator(PAGE).getByRole('group', { name: row }).getByRole('radio', { name });
const onScreenOf = async (page: Page) =>
	(
		(await (await page.request.get('/api/room/settings')).json()) as {
			data: { tvOnScreen?: Record<string, unknown> } & Record<string, unknown>;
		}
	).data;

async function openOnScreen(page: Page): Promise<void> {
	await page.goto('/room/tv/screen');
	await expect(page.getByRole('heading', { level: 1, name: 'TV look: on screen' })).toBeVisible();
	await expect(page.locator(PREVIEW)).toBeVisible();
}

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('C-06 §5: a new room shows every pill; AT-05: QR Off leaves the code alone, Room code off leaves none, one PUT each', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await openOnScreen(sam);
		for (const p of ['next', 'cheers', 'qr', 'progress']) await expect(pill(sam, p)).toHaveCount(1);
		await expect(pill(sam, 'cheers')).toContainText('0 cheers');
		await expect(option(sam, 'Who sings next', 'Near the end')).toHaveAttribute('aria-checked', 'true');
		await expect(option(sam, 'Join QR', 'Between songs')).toHaveAttribute('aria-checked', 'true');

		const puts: unknown[] = [];
		sam.on('request', (r) => {
			if (r.url().endsWith('/api/room/settings') && r.method() === 'PUT') puts.push(r.postDataJSON());
		});
		await option(sam, 'Join QR', 'Off').click();
		await expect(pill(sam, 'qr')).toHaveCount(0);
		await expect(pill(sam, 'code')).toHaveCount(1);
		await expect(pill(sam, 'code')).toContainText(/[A-Z]{4} \d{2}/);
		await toggle(sam, 'Room code').click();
		await expect(pill(sam, 'code')).toHaveCount(0);
		await expect
			.poll(() => puts)
			.toEqual([{ patch: { tvOnScreen: { qr: 'off' } } }, { patch: { tvOnScreen: { code: false } } }]);
		await expect.poll(async () => (await onScreenOf(sam)).tvOnScreen).toMatchObject({ qr: 'off', code: false });
		// Another phone's page follows the room (AR-16).
		const jo = await world.openPhone('Jo');
		await openOnScreen(jo);
		await expect(option(jo, 'Join QR', 'Off')).toHaveAttribute('aria-checked', 'true');
		await expect(pill(jo, 'code')).toHaveCount(0);
	});

	test('C-06-AT-06: Who sings next › Off takes the Next pill away and Off is checked', async ({ world }) => {
		const sam = await world.openPhone('Sam');
		await openOnScreen(sam);
		await option(sam, 'Who sings next', 'Off').click();
		await expect(pill(sam, 'next')).toHaveCount(0);
		await expect(option(sam, 'Who sings next', 'Off')).toHaveAttribute('aria-checked', 'true');
		await expect.poll(async () => (await onScreenOf(sam)).tvOnScreen?.next).toBe('off');
	});

	test('C-06 §5: the preview ends on the room value when the room never takes ours: at once on another phone change, else after the hold', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		const alex = await world.openPhone('Alex');
		await openOnScreen(sam);
		// Sam's Off is answered ok but never reaches the room, as a lost or merged `room.patch` would leave it.
		await sam.route('**/api/room/settings', (route) =>
			route.request().method() === 'PUT'
				? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: {} }) })
				: route.continue()
		);
		await option(sam, 'Who sings next', 'Off').click();
		await expect(pill(sam, 'next')).toHaveCount(0);
		// Alex sets Always: the room moved to a value Sam never sent, so the hold ends at once, well inside its bound.
		const put = await alex.request.put('/api/room/settings', { data: { patch: { tvOnScreen: { next: 'always' } } } });
		expect(put.ok()).toBe(true);
		await expect(pill(sam, 'next')).toHaveCount(1, { timeout: 1_500 });
		await expect(option(sam, 'Who sings next', 'Always')).toHaveAttribute('aria-checked', 'true');

		// Nobody else moves it: the preview and the row go back to the room's own value once the hold runs out.
		await toggle(sam, 'Cheers on the TV').click();
		await expect(pill(sam, 'cheers')).toHaveCount(0);
		await expect(pill(sam, 'cheers')).toHaveCount(1, { timeout: 5_000 });
		await expect(toggle(sam, 'Cheers on the TV')).toHaveAttribute('aria-checked', 'true');
		await sam.unroute('**/api/room/settings');
	});

	test('C-06-AT-07 (no fixture): a 500 rolls Cheers on the TV back with the row error, and the pill comes back', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await openOnScreen(sam);
		await sam.route('**/api/room/settings', (route) =>
			route.request().method() === 'PUT'
				? route.fulfill({
						status: 500,
						contentType: 'application/json',
						body: JSON.stringify({ ok: false, code: 'internal', retryable: true })
					})
				: route.continue()
		);
		await toggle(sam, 'Cheers on the TV').click();
		// One row in error, and it is Cheers on the TV's (the only one changed).
		await expect(sam.locator(PAGE).locator('.setr').getByRole('alert')).toContainText("Couldn't save");
		await expect(toggle(sam, 'Cheers on the TV')).toHaveAttribute('aria-checked', 'true');
		await expect(pill(sam, 'cheers')).toHaveCount(1);
		await sam.unroute('**/api/room/settings');
		expect((await onScreenOf(sam)).tvOnScreen?.cheers).toBe(true);
	});

	test('C-06-AT-03, AT-09: Space on Progress bar flips it and the bar goes; saves add no entry, Back is /room', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await sam.goto('/room');
		await openOnScreen(sam);
		await toggle(sam, 'Progress bar').focus();
		await sam.keyboard.press('Space');
		await expect(toggle(sam, 'Progress bar')).toHaveAttribute('aria-checked', 'false');
		await expect(pill(sam, 'progress')).toHaveCount(0);
		await expect.poll(async () => (await onScreenOf(sam)).tvOnScreen?.progress).toBe(false);
		await sam.goBack();
		await expect(sam).toHaveURL(/\/room$/);
	});

	test('C-06-AT-08: locked, the plate and every control off; offline, every control off', async ({ world }) => {
		const alex = await world.openPhone('Alex');
		expect((await alex.request.post('/api/room/host')).status()).toBe(200);
		expect((await alex.request.put('/api/room/host/locks', { data: { locks: ['settings'], all: false } })).ok()).toBe(
			true
		);
		const sam = await world.openPhone('Sam');
		await openOnScreen(sam);
		await expect(sam.locator(`${PAGE} [data-region="lock-plate"]`)).toContainText('Alex is the host');
		for (const name of ['Progress bar', 'Cheers on the TV', 'Room code'])
			await expect(toggle(sam, name)).toBeDisabled();
		await expect(option(sam, 'Join QR', 'Off')).toBeDisabled();
		await openOnScreen(alex);
		await expect(toggle(alex, 'Progress bar')).toBeEnabled();
		await alex.context().setOffline(true);
		await expect(toggle(alex, 'Progress bar')).toBeDisabled();
		await expect(option(alex, 'Who sings next', 'Off')).toBeDisabled();
		await alex.context().setOffline(false);
	});

	test('C-06-AT-01: at 320 with 130 % text the preview and Progress bar are in view, and every pill stays inside the preview', async ({
		world
	}) => {
		const sam = await world.openPhone('Sam');
		await sam.setViewportSize({ width: 320, height: 640 });
		await openOnScreen(sam);
		await sam.evaluate(() => (document.documentElement.style.fontSize = '130%'));
		await expect(sam.locator(PREVIEW)).toBeInViewport();
		await expect(toggle(sam, 'Progress bar')).toBeInViewport();
		const frame = (await sam.locator(`${PREVIEW} figure`).boundingBox())!;
		for (const p of ['next', 'cheers', 'qr']) {
			const b = (await pill(sam, p).boundingBox())!;
			expect(b.x, p).toBeGreaterThanOrEqual(frame.x - 0.5);
			expect(b.y, p).toBeGreaterThanOrEqual(frame.y - 0.5);
			expect(b.x + b.width, p).toBeLessThanOrEqual(frame.x + frame.width + 0.5);
			expect(b.y + b.height, p).toBeLessThanOrEqual(frame.y + frame.height + 0.5);
		}
		expect(await sam.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	});

	// The PR's frames: SCREEN_SHOTS=<dir> writes them; any other run skips this.
	test('frames: C-06 at 390 and 320', async ({ world }) => {
		const dir = process.env.SCREEN_SHOTS;
		test.skip(!dir, 'SCREEN_SHOTS unset');
		const sam = await world.openPhone('Sam');
		for (const width of [390, 320]) {
			await sam.setViewportSize({ width, height: 844 });
			await openOnScreen(sam);
			await sam.screenshot({ path: `${dir}/c06-${width}.png` });
		}
		await option(sam, 'Join QR', 'Off').click();
		await option(sam, 'Who sings next', 'Off').click();
		await expect(pill(sam, 'next')).toHaveCount(0);
		await expect(option(sam, 'Who sings next', 'Off')).toHaveAttribute('aria-checked', 'true');
		// The segments' thumb slides over `ui` (320 ms): let it land before the frame.
		await sam.waitForTimeout(500);
		await sam.screenshot({ path: `${dir}/c06-off-320.png` });
	});
});
