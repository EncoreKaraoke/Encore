// ENC-NOW-118 (G-18; C-NOW-01 to C-NOW-05, C-DRW-01, AR-25, AR-33): the Now bar's pill wired to the store, on a real
// build, previewed (DL-BLD-58), in a real room: Zed's turn first, then Ana's.
// shortcut: no fixtures run in this build, so the §5 rows that need `?at=` or `?state=` (AT-05's parity pairs,
// AT-06's full table, AT-13, AT-14, AT-17) are unit-tested on the pure parts (nowbar-from-party.test.ts) and land as
// probes with the fixture-backed screens. The drawer's song card and playback row are H-05's (AT-08, and #1916).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { withTurn } from '../../world/turns';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';

const BAR = '[data-region="nowbar"]';
const BANNER = '[data-region="conn-banner"]';
const handle = (page: Page) => page.locator(BAR).getByRole('button', { name: /^Pull up:/ });
const body = (page: Page) => page.locator(`${BAR} .open`);

test.describe('previewed', () => {
	test('G-18-AT-03, AT-06 (live), AT-07: the pill reads your place; tap opens the line at /line; Back, Forward; ↑ and Escape', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const { page, worker } = await withTurn(world, 'Ana');
		// The room's TV is on, so line 2 is your place, not "The TV is reconnecting" (which outranks it).
		await world.openTv();
		await page.setViewportSize({ width: 390, height: 760 });
		await page.goto('/playlists');
		// Ana waits behind Zed: her place is the server's (D-25). Zed's 8 s song is all its own last 30 s, so she is up
		// after it (NG-037, #6237).
		await expect(page.locator(BAR)).toContainText(/You're (2nd|next|up after this)/);
		await expect(body(page)).toHaveAccessibleName(/Open Now$/);
		await handle(page).click();
		await expect(page).toHaveURL(/\/line$/);
		await expect(page.getByRole('dialog')).toBeVisible();
		// The drawer covers the bar on a phone (G-19 §5) and the nav stays lit on the page beneath: Playlists lives
		// under You (ENC-NGSH-001).
		await expect(page.locator('nav[aria-label="Main"] [aria-current="page"]')).toHaveText('You');
		await page.goBack();
		await expect(page).toHaveURL(/\/playlists$/);
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await page.goForward();
		await expect(page).toHaveURL(/\/line$/);
		await expect(page.getByRole('dialog')).toBeVisible();
		await page.goBack();
		await expect(page.getByRole('dialog')).toHaveCount(0);

		// AT-07: ↑ on the handle opens at the line, focus on its heading; Escape puts focus back on the handle.
		await handle(page).focus();
		await page.keyboard.press('ArrowUp');
		await expect(page).toHaveURL(/\/line$/);
		await expect(page.locator('#ds-line')).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(page).toHaveURL(/\/playlists$/);
		await expect(handle(page)).toBeFocused();
		await worker.stop();
	});

	test("CLAIM 1: the handle's 44 px target stays inside the bar, so no page control is under it (#3295)", async ({
		world
	}) => {
		test.setTimeout(120_000);
		const { page, worker } = await withTurn(world, 'Ana');
		// 599: the widest phone; from 600 it is the canvas, whose band has no handle (ENC-NGW-001, AT-W-35).
		for (const width of [390, 320, 599]) {
			await page.setViewportSize({ width, height: 760 });
			await page.goto('/');
			await expect(handle(page)).toBeVisible();
			const [h, bar] = await Promise.all([handle(page).boundingBox(), page.locator(BAR).boundingBox()]);
			const at = `at ${width} px`;
			// Half a pixel for subpixel layout; anything past it is a band of the page the handle takes taps from.
			expect(h!.y, `the handle's top ${at}`).toBeGreaterThanOrEqual(bar!.y - 0.5);
			expect(h!.x, `the handle's left ${at}`).toBeGreaterThanOrEqual(bar!.x - 0.5);
			expect(h!.x + h!.width, `the handle's right ${at}`).toBeLessThanOrEqual(bar!.x + bar!.width + 0.5);
			expect(h!.height, `the handle's target ${at}`).toBeGreaterThanOrEqual(44);
		}
		await worker.stop();
	});

	test('G-18-AT-04: a cold /line opens the drawer at the line; closing replaces it with home, no extra Back entry', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const { page, worker } = await withTurn(world, 'Ana');
		await page.setViewportSize({ width: 390, height: 760 });
		await page.goto('/playlists');
		await page.goto('/line');
		await expect(page.getByRole('dialog')).toBeVisible();
		await expect(page.locator('#ds-line')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(page).toHaveURL(/:\d+\/$/);
		// The cold /line entry was replaced: Back goes to the page before it, not to the drawer.
		await page.goBack();
		await expect(page).toHaveURL(/\/playlists$/);
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await worker.stop();
	});

	test('G-18-AT-17: after your first Add the hint shows once, on the browsing page you added from; a reload never shows it again', async ({
		world
	}, testInfo) => {
		test.setTimeout(120_000);
		// The Add is Search's (G-06), a browsing page: the hint shows there, at once, for 8 s. Ana is 2nd behind Zed and
		// Yan, since a "You're next" pill shows none (R4A-06); with no TV yet, Zed's song holds the stage.
		const worker = await startFakeWorker(world);
		const zed = await world.openPhone('Zed');
		await readySong(world, zed, 'caroline');
		await queueReady(zed, 'caroline');
		await queueReady(await world.openPhone('Yan'), 'caroline');
		const page = await world.openPhone('Ana');
		await queueReady(page, 'caroline');
		const hint = page.locator(BAR).getByRole('button', { name: 'Pull up for the line' });
		await expect(hint).toBeVisible();
		await page.setViewportSize({ width: 390, height: 844 });
		await page.locator(BAR).screenshot({ path: testInfo.outputPath('hint-390.png') });
		await page.setViewportSize({ width: 320, height: 640 });
		await page.locator(BAR).screenshot({ path: testInfo.outputPath('hint-320.png') });
		const seen = await page.evaluate(
			() => (JSON.parse(localStorage.getItem('enc-device') ?? '{}') as { seenHints?: string[] }).seenHints
		);
		expect(seen).toContain('pill-hint');
		// Tapping it opens what the pill does: on a phone, Now (ENC-NGNOW-001), which holds the line.
		await hint.click();
		await expect(page).toHaveURL(/\/now$/);
		await page.goBack();
		// The TV on, so line 2 is her place rather than "The TV is reconnecting".
		await world.openTv();
		await page.reload();
		await expect(page.locator(BAR)).toContainText(/You're (2nd|next)/);
		await expect(hint).toHaveCount(0);
		await worker.stop();
	});

	test('D-06: one tap on Clap sends exactly one react op for the song on stage', async ({ world }) => {
		test.setTimeout(120_000);
		const { worker } = await withTurn(world, 'Gil');
		await world.openTv();
		// Fay has no turn: browsing while Zed sings, so the pill offers Clap (not Get ready).
		const page = await world.openPhone('Fay');
		const sent: { op?: { op?: string; kind?: string; turnId?: string } }[] = [];
		page.on('websocket', (ws) => {
			if (!ws.url().includes('role=phone')) return;
			ws.on('framesent', (f) => {
				try {
					const m = JSON.parse(String(f.payload)) as { t?: string; op?: { op?: string } };
					if (m.t === 'cmd') sent.push(m);
				} catch {
					// not JSON
				}
			});
		});
		await page.goto('/');
		const clap = page.locator(BAR).getByRole('button', { name: /^Clap for Zed/ });
		await expect(clap).toBeVisible({ timeout: 15_000 });
		await clap.click();
		await expect.poll(() => sent.filter((m) => m.op?.op === 'react').length).toBe(1);
		// Nothing else follows it.
		await page.waitForTimeout(500);
		const reacts = sent.filter((m) => m.op?.op === 'react');
		expect(reacts).toHaveLength(1);
		expect(reacts[0]!.op).toMatchObject({ op: 'react', kind: 'clap' });
		expect(reacts[0]!.op!.turnId).toBeTruthy();
		await worker.stop();
	});

	test('G-18-AT-12 (offline): Reconnecting… with your place, Clap gone; Connected for 2 s on return', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const { page, first, worker } = await withTurn(world, 'Bo');
		await world.openTv();
		await page.goto('/');
		await expect(page.locator(BAR)).toContainText(/You're/);
		// Paused, so Zed's 8 s song holds the stage: the TV plays it (#3185), and its end would move Bo to /turn
		// inside the 2 s this reads.
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(true);
		await sendPlayerCommand(first, { cmd: 'pause' });
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);
		await page.waitForLoadState('networkidle');
		await page.context().setOffline(true);
		// The banner says "Reconnecting…" and "Connected again"; the bar, on the same timer, only keeps your place (#4080).
		await expect(page.locator(BANNER)).toContainText('Reconnecting…', { timeout: 6_000 });
		await expect(page.locator(BAR)).toContainText(/You're still (2nd|1st)/);
		await expect(page.locator(BAR).getByRole('button', { name: /^Clap/ })).toHaveCount(0);
		await page.context().setOffline(false);
		await expect(page.locator(BANNER)).toContainText('Connected again', { timeout: 10_000 });
		await expect(page.locator(BANNER)).toHaveCount(0, { timeout: 4_000 });
		await worker.stop();
	});

	test('G-18-AT-09, AT-10, AT-11: the keyboard hides the bar; drawer motion ≤ 400 ms, none under reduced motion', async ({
		world
	}) => {
		const page = await world.openPhone('Cy');
		await page.setViewportSize({ width: 390, height: 760 });
		// Search's field takes focus on arrival (G-06), so the bar starts hidden; away from the field it is back.
		await page.goto('/search');
		const field = page.getByRole('searchbox', { name: 'Song or artist' });
		await expect(field).toBeFocused();
		await expect(page.locator(BAR)).toBeHidden();
		await field.blur();
		await expect(handle(page)).toBeVisible();
		const dock = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--dock-h'));
		const docked = await dock();
		expect(parseFloat(docked)).toBeGreaterThan(0);
		await field.focus();
		await expect(page.locator(BAR)).toBeHidden();
		expect(await dock()).toBe('0rem');
		await field.blur();
		await expect(handle(page)).toBeVisible();
		await expect.poll(dock).toBe(docked);

		/** Every finite animation running right after `act`, as duration + delay in ms. */
		const motion = async (act: () => Promise<void>) => {
			await act();
			return page.evaluate(() =>
				document
					.getAnimations()
					.map((a) => a.effect?.getTiming())
					.filter((x) => x && x.iterations !== Infinity)
					.map((x) => Number(x!.duration) + Number(x!.delay ?? 0))
			);
		};
		const open = await motion(() => handle(page).click());
		await expect(page.getByRole('dialog')).toBeVisible();
		const close = await motion(() => page.keyboard.press('Escape'));
		await expect(page.getByRole('dialog')).toHaveCount(0);
		for (const ms of [...open, ...close]) expect(ms).toBeLessThanOrEqual(400);

		await page.emulateMedia({ reducedMotion: 'reduce' });
		const still = [
			...(await motion(() => handle(page).click())),
			...(await motion(() => page.keyboard.press('Escape')))
		];
		expect(still.filter((ms) => ms > 1)).toEqual([]);
	});

	// The PR's frames and GIF for the hint: BAR_SHOTS=<dir> writes them; any other run skips this.
	test('frames and motion: the first-time hint at 390 and 320, tapping it, and a cold /line', async ({
		world,
		browser
	}) => {
		const dir = process.env.BAR_SHOTS;
		test.skip(!dir, 'BAR_SHOTS not set');
		test.setTimeout(180_000);
		const worker = await startFakeWorker(world);
		const zed = await world.openPhone('Zed');
		await readySong(world, zed, 'caroline');
		await queueReady(zed, 'caroline');
		await world.openTv();
		const ctx = await browser.newContext({
			baseURL: world.baseURL,
			viewport: { width: 390, height: 760 },
			recordVideo: { dir: dir!, size: { width: 390, height: 760 } }
		});
		const rec = await ctx.newPage();
		await world.joinAs(rec, 'Hal');
		await queueReady(rec, 'caroline');
		await rec.goto('/');
		const hint = rec.locator(BAR).getByRole('button', { name: 'Pull up for the line' });
		await expect(hint).toBeVisible();
		await rec.waitForTimeout(900);
		await rec.screenshot({ path: `${dir}/hint-390.png` });
		await rec.setViewportSize({ width: 320, height: 640 });
		await rec.waitForTimeout(300);
		await rec.screenshot({ path: `${dir}/hint-320.png` });
		await rec.setViewportSize({ width: 390, height: 760 });
		await rec.waitForTimeout(500);
		await hint.click();
		await expect(rec.getByRole('dialog')).toBeVisible();
		await rec.waitForTimeout(700);
		await rec.keyboard.press('Escape');
		await rec.waitForTimeout(600);
		await rec.goto('/line');
		await expect(rec.getByRole('dialog')).toBeVisible();
		await rec.waitForTimeout(700);
		await rec.screenshot({ path: `${dir}/cold-line-390.png` });
		await rec.keyboard.press('Escape');
		await rec.waitForTimeout(700);
		await ctx.close();
		await worker.stop();
	});

	// The PR's frames: BAR_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the pill in the line, the drawer open, and offline, at 390 and 320', async ({ world }) => {
		const dir = process.env.BAR_SHOTS;
		test.skip(!dir, 'BAR_SHOTS not set');
		test.setTimeout(120_000);
		const { page, worker } = await withTurn(world, 'Dee');
		await world.openTv();
		for (const width of [390, 320]) {
			await page.setViewportSize({ width, height: 640 });
			await page.goto('/');
			await expect(page.locator(BAR)).toContainText(/You're/);
			await page.waitForLoadState('networkidle');
			await page.screenshot({ path: `${dir}/in-line-${width}.png` });
			await handle(page).click();
			await expect(page.getByRole('dialog')).toBeVisible();
			await page.waitForTimeout(500);
			await page.screenshot({ path: `${dir}/drawer-${width}.png` });
			await page.keyboard.press('Escape');
			await expect(page.getByRole('dialog')).toHaveCount(0);
			// Escape put focus back on the handle; the frame is of the pill, not its focus ring.
			await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
			await page.context().setOffline(true);
			await expect(page.locator(BAR)).toContainText('Reconnecting…', { timeout: 6_000 });
			await page.screenshot({ path: `${dir}/offline-${width}.png` });
			await page.context().setOffline(false);
			await expect(page.locator(BAR)).not.toContainText('Reconnecting', { timeout: 10_000 });
		}
		await worker.stop();
	});
});
