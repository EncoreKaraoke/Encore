// ENC-NOW-305 (H-05; D-02, D-05, D-31, D-38): Now's room controls (the phone's drawer went, ENC-NGBE-090) on a real build, previewed (DL-BLD-58), in a
// real room: Zed's song on stage, Ana waiting behind it, Fay with no turn (so her Skip carries Undo: her own turn
// doesn't start next). The fixture song is short, so each test pauses it first to hold it on stage.
// shortcut: no fixtures run in this build, so AT-02's quality matrix, AT-04's parity, AT-05's §5 rows, AT-07 (the
// fixture's `next`) land with the fixture-backed screens; AT-01 runs at 320 × t100, AT-13 at 1280. The
// pages are Discover (`/`): Search (G-06) focuses its field on arrival, which hides the pill on a phone.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { withTurn } from '../../world/turns';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';

const BAR = '[data-region="nowbar"]';
// The toast showing now, not the one on its way out (C-TST-01: one at a time).
const TOAST = '[data-sonner-toast][data-removed="false"]';
const card = (page: Page) => page.locator('[data-region="song-card"]');
const pb = (page: Page, name: string | RegExp) =>
	card(page).getByRole('group', { name: 'Playback' }).getByRole('button', { name });

/** Now's song title: an `h2` on the page (`NowCard page`), an `h3` in the canvas's panel. */
const songTitle = (page: Page) => card(page).locator(':is(h2, h3)').first();

/** The pill's handle pushes Now, whose song card heads the page (ENC-NGBE-090: the phone has no drawer). */
async function openNow(page: Page): Promise<void> {
	await page.locator(`${BAR} .handle`).click();
	await expect(page).toHaveURL(/\/now$/);
	await expect(page.locator('[data-region="now-page"]')).toBeVisible();
}

/** The song on stage, paused by `page` so the short fixture song stays put; its toast goes before the test's own. */
async function holdSong(page: Page): Promise<string> {
	await expect(pb(page, 'Pause')).toBeEnabled({ timeout: 20_000 });
	const title = (await songTitle(page).textContent())!.trim();
	await pb(page, 'Pause').click();
	await expect(pb(page, 'Resume')).toBeVisible();
	await page.locator(TOAST).getByRole('button', { name: 'Undo' }).waitFor();
	return title;
}

test.describe('previewed', () => {
	test('H-05-AT-08, AT-06: Pause → "Paused." with the TV line and Undo; Skip → "You skipped Zed’s …", Undo puts it back', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const { worker } = await withTurn(world, 'Ana');
		const fay = await world.openPhone('Fay');
		await fay.goto('/');
		await world.openTv();
		await openNow(fay);
		const title = await holdSong(fay);
		const toast = fay.locator(TOAST);
		await expect(toast).toContainText('Paused.');
		await expect(toast).toContainText('On the TV: Paused by Fay');
		// DS-06: icon and word swap; Undo is the inverse op.
		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect(pb(fay, 'Pause')).toBeVisible();
		await pb(fay, 'Pause').click();
		await expect(pb(fay, 'Resume')).toBeVisible();

		await pb(fay, 'Skip').click();
		await expect(toast).toContainText(`You skipped Zed's ${title}.`);
		await expect(toast).toContainText('On the TV: Fay skipped the song');
		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect(songTitle(fay)).toHaveText(title);
		await expect(card(fay)).toContainText('Zed');
		await worker.stop();
	});

	// NG-037 rule 4 (#5899): the singer's mini-bar has one action, Pause or Play; End song is the Singing sheet's,
	// whose confirm flow/singing.spec.ts walks.
	test('H-05-AT-10: your own song’s mini-bar has Play while held, and no End; offline it has neither', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const worker = await startFakeWorker(world);
		const zed = await world.openPhone('Zed');
		await readySong(world, zed, 'caroline');
		await queueReady(zed, 'caroline');
		const fay = await world.openPhone('Fay');
		await zed.goto('/');
		await fay.goto('/');
		await world.openTv();
		// Fay holds the short song from Now; the singer keeps the tabs and the bar (#5495).
		await openNow(fay);
		await holdSong(fay);
		const play = zed.locator(BAR).getByRole('button', { name: 'Resume' });
		await expect(play).toBeVisible({ timeout: 20_000 });
		await expect(zed.locator(BAR).getByRole('button', { name: 'End song' })).toHaveCount(0);
		// AR-23: Play doesn't queue, so offline the bar has none.
		await zed.context().setOffline(true);
		await expect(play).toHaveCount(0, { timeout: 15_000 });
		await zed.context().setOffline(false);
		await worker.stop();
	});

	test('H-05-AT-11: under "Only the singer", Skip says the rule with Turns, and sends nothing', async ({ world }) => {
		test.setTimeout(120_000);
		const { worker } = await withTurn(world, 'Ana');
		const fay = await world.openPhone('Fay');
		const set = await fay.request.put('/api/room/settings', { data: { patch: { whoCanSkip: 'singer' } } });
		expect(set.ok(), `PUT /api/room/settings answered ${set.status()}`).toBe(true);
		await fay.goto('/');
		await world.openTv();
		await openNow(fay);
		const title = await holdSong(fay);
		await pb(fay, 'Skip').click();
		const toast = fay.locator(TOAST);
		await expect(toast).toContainText('Only the singer can skip tonight');
		await expect(toast.getByRole('button', { name: 'Turns' })).toBeVisible();
		await expect(songTitle(fay)).toHaveText(title);
		await worker.stop();
	});

	test('H-05-AT-09, AT-SET-23: Skip locked by the host reads its lock, toasts "Hana locked this"; Pause still works', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const { worker } = await withTurn(world, 'Ana');
		const hana = await world.openPhone('Hana');
		expect((await hana.request.post('/api/room/host')).status()).toBe(200);
		const locked = await hana.request.put('/api/room/host/locks', { data: { locks: ['skip'], all: false } });
		expect(locked.ok(), `PUT /api/room/host/locks answered ${locked.status()}`).toBe(true);
		const fay = await world.openPhone('Fay');
		await fay.goto('/');
		await world.openTv();
		await openNow(fay);
		await holdSong(fay);
		await expect(fay.locator(TOAST)).toContainText('Paused.');
		const skip = pb(fay, 'Skip: locked by Hana. Ask Hana');
		await expect(skip).toBeVisible();
		await skip.click();
		await expect(fay.locator(TOAST)).toContainText('Hana locked this');
		await expect(fay.getByRole('dialog', { name: 'Skip is locked' })).toHaveCount(0);
		await worker.stop();
	});

	test('H-05-AT-03, AT-12: Room › opens the sheet, focus on Room; Escape back to Room ›; Close then Back leaves Now', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const fay = await world.openPhone('Fay');
		await fay.setViewportSize({ width: 390, height: 844 });
		await fay.goto('/');
		await openNow(fay);
		const row = fay.locator('[data-region="room-row"]').getByRole('button', { name: /^Room/ });
		await row.focus();
		await fay.keyboard.press('Enter');
		await expect(fay).toHaveURL(/\/now$/);
		const sheet = fay.getByRole('dialog', { name: 'Room', exact: true });
		await expect(sheet).toBeVisible();
		await expect(sheet.getByRole('heading', { name: 'Room' })).toBeFocused();
		await expect(sheet).toContainText('Take host');
		await fay.keyboard.press('Escape');
		await expect(sheet).toHaveCount(0);
		await expect(row).toBeFocused();

		// AT-03: with no drawer under it the sheet's ‹ is Close, back to Now; Back leaves Now, and Forward is Now again,
		// not the sheet (ENC-NGBE-090).
		await row.click();
		await sheet.getByRole('button', { name: 'Close' }).first().click();
		await expect(sheet).toHaveCount(0);
		await expect(fay).toHaveURL(/\/now$/);
		await expect(fay.locator('[data-region="now-page"]')).toBeVisible();
		await fay.goBack();
		await expect(fay).toHaveURL(/:\d+\/$/);
		await expect(fay.locator('[data-region="now-page"]')).toHaveCount(0);
		await fay.goForward();
		await expect(fay.locator('[data-region="now-page"]')).toBeVisible();
		await expect(sheet).toHaveCount(0);
	});

	test('H-05-AT-13 (wide): with the panel open, Room › is a centred dialog with no ‹, the panel inert behind it until Escape', async ({
		world
	}) => {
		const fay = await world.openPhone('Fay');
		await fay.setViewportSize({ width: 1280, height: 800 });
		// A cold drawer entry opens the panel: the band's song and a cold `/now` grow Now in place (ENC-NGW-003, #6040).
		await fay.goto('/now/deck');
		const panel = fay.locator('aside[data-region="side-panel"]');
		await expect(panel).toBeVisible();
		const row = panel.locator('[data-region="room-row"]').getByRole('button', { name: /^Room/ });
		await row.click();
		const sheet = fay.getByRole('dialog', { name: 'Room', exact: true });
		await expect(sheet).toBeVisible();
		await expect(sheet.getByRole('button', { name: 'Back to the drawer' })).toHaveCount(0);
		await sheet.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
		const box = (await sheet.boundingBox())!;
		expect(box.x + box.width / 2).toBeCloseTo(640, 0);
		// Inert behind the modal: no pointer reaches it, Tab stays in the dialog, and a screen reader can't reach it
		// either (Chromium's own accessibility tree has no × while the dialog is up).
		await expect(panel).toHaveAttribute('inert');
		expect(await panel.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
		for (let i = 0; i < 6; i++) {
			await fay.keyboard.press('Tab');
			expect(await sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true);
		}
		const closeExposed = async () => {
			const cdp = await fay.context().newCDPSession(fay);
			const { nodes } = await cdp.send('Accessibility.getFullAXTree');
			await cdp.detach();
			return nodes.some((n) => !n.ignored && n.name?.value === 'Close the side panel');
		};
		expect(await closeExposed()).toBe(false);
		// Escape gives it back, with focus on Room ›.
		await fay.keyboard.press('Escape');
		await expect(sheet).toHaveCount(0);
		await expect(panel).toBeVisible();
		await expect(panel).not.toHaveAttribute('inert');
		await expect.poll(() => panel.evaluate((el) => getComputedStyle(el).pointerEvents)).not.toBe('none');
		await expect(row).toBeFocused();
		expect(await closeExposed()).toBe(true);
	});

	test('C-22 §1: with no host, the Room sheet’s Take host row opens Take host in its place; Not now is back on Now; Take host goes to /room/host', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const fay = await world.openPhone('Fay');
		await fay.setViewportSize({ width: 390, height: 844 });
		// Discover, not /search: the search field takes focus on load, which hides the Now bar.
		await fay.goto('/');
		await openNow(fay);
		await fay.locator('[data-region="room-row"]').getByRole('button', { name: /^Room/ }).click();
		const room = fay.getByRole('dialog', { name: 'Room', exact: true });
		await room.getByRole('link', { name: /^Take host/ }).click();
		const take = fay.locator('[data-region="take-host"]');
		await expect(take.getByRole('heading', { name: 'Take host?' })).toBeVisible();
		await expect(room).toHaveCount(0);
		if (process.env.ROOM_SHOTS) await fay.screenshot({ path: `${process.env.ROOM_SHOTS}/take-host-from-room-390.png` });
		// Not now: the sheet took the Room sheet's entry, so closing it goes back to Now, as the Room sheet does.
		await take.getByRole('button', { name: 'Not now' }).click();
		await expect(take).toHaveCount(0);
		const row = fay.locator('[data-region="room-row"]').getByRole('button', { name: /^Room/ });
		await expect(row).toBeVisible();

		await row.click();
		await room.getByRole('link', { name: /^Take host/ }).click();
		await take.getByRole('button', { name: 'Take host' }).click();
		await expect(fay).toHaveURL(/\/room\/host$/, { timeout: 10_000 });
	});

	test('H-05: a cold /now?room=1 opens the Room sheet over Now; its Close leaves Now', async ({ world }) => {
		const fay = await world.openPhone('Fay');
		await fay.goto('/now?room=1');
		const sheet = fay.getByRole('dialog', { name: 'Room', exact: true });
		await expect(sheet).toBeVisible();
		// On a phone `/now` is the Now page (ENC-NGNOW-001): no drawer under the sheet, so its ‹ is Close.
		await expect(fay.locator('[data-drawer]')).toHaveCount(0);
		await sheet.getByRole('button', { name: 'Close' }).first().click();
		await expect(sheet).toHaveCount(0);
		await expect(fay).toHaveURL(/\/now$/);
		await expect(fay.locator('[data-region="now-page"] [data-region="room-row"]')).toBeVisible();
	});

	test('H-05-AT-14: under reduced motion, opening the Room sheet runs no animation over 1 ms', async ({ world }) => {
		const fay = await world.openPhone('Fay');
		await fay.emulateMedia({ reducedMotion: 'reduce' });
		await fay.goto('/');
		await openNow(fay);
		await fay.locator('[data-region="room-row"]').getByRole('button').click();
		const ms = await fay.evaluate(() =>
			document
				.getAnimations()
				.map((a) => a.effect?.getTiming())
				.filter((x) => x && x.iterations !== Infinity)
				.map((x) => Number(x!.duration) + Number(x!.delay ?? 0))
		);
		expect(ms.filter((m) => m > 1)).toEqual([]);
	});

	// The PR's frames and GIF: ROOM_SHOTS=<dir> writes them; any other run skips this.
	test('frames and motion: the song card, Pause with Undo, a locked Skip, the Room sheet, at 390 and 320', async ({
		world,
		browser
	}) => {
		const dir = process.env.ROOM_SHOTS;
		test.skip(!dir, 'ROOM_SHOTS not set');
		test.setTimeout(180_000);
		const worker = await startFakeWorker(world);
		const zed = await world.openPhone('Zed');
		await readySong(world, zed, 'caroline');
		await queueReady(zed, 'caroline');
		const hana = await world.openPhone('Hana');
		expect((await hana.request.post('/api/room/host')).status()).toBe(200);
		await hana.request.put('/api/room/host/locks', { data: { locks: ['skip'], all: false } });
		const ctx = await browser.newContext({
			baseURL: world.baseURL,
			viewport: { width: 390, height: 760 },
			recordVideo: { dir: dir!, size: { width: 390, height: 760 } }
		});
		const fay = await ctx.newPage();
		await world.joinAs(fay, 'Fay');
		await fay.goto('/');
		await world.openTv();
		await openNow(fay);
		await holdSong(fay);
		await fay.waitForTimeout(600);
		await fay.screenshot({ path: `${dir}/paused-toast-390.png` });
		await fay.locator(TOAST).getByRole('button', { name: 'Undo' }).click();
		await expect(pb(fay, 'Pause')).toBeVisible();
		await fay.waitForTimeout(600);
		await pb(fay, 'Pause').click();
		await expect(pb(fay, 'Resume')).toBeVisible();
		await fay.waitForTimeout(400);
		await pb(fay, /^Skip: locked/).click();
		await expect(fay.locator(TOAST)).toContainText('locked this');
		await fay.waitForTimeout(700);
		await fay.screenshot({ path: `${dir}/locked-390.png` });
		await fay.waitForTimeout(500);
		await fay.locator('[data-region="room-row"]').getByRole('button').click();
		await expect(fay.getByRole('dialog', { name: 'Room', exact: true })).toBeVisible();
		await fay.waitForTimeout(700);
		await fay.screenshot({ path: `${dir}/room-sheet-390.png` });
		await fay.keyboard.press('Escape');
		await fay.waitForTimeout(500);
		await fay.setViewportSize({ width: 320, height: 640 });
		await fay.waitForTimeout(500);
		await fay.screenshot({ path: `${dir}/card-320.png` });
		await fay.locator('[data-region="room-row"]').getByRole('button').click();
		await fay.waitForTimeout(700);
		await fay.screenshot({ path: `${dir}/room-sheet-320.png` });
		await fay.keyboard.press('Escape');
		await fay.waitForTimeout(500);
		await ctx.close();
		await worker.stop();
	});

	test('H-05-AT-01: the host at 320 lands on the song card with Pause and Skip on screen', async ({ world }) => {
		test.setTimeout(120_000);
		const { worker } = await withTurn(world, 'Ana');
		const sam = await world.openPhone('Sam');
		expect((await sam.request.post('/api/room/host')).status()).toBe(200);
		await sam.setViewportSize({ width: 320, height: 640 });
		await sam.goto('/playlists');
		await world.openTv();
		await openNow(sam);
		await expect(pb(sam, 'Pause')).toBeInViewport({ ratio: 1, timeout: 20_000 });
		await expect(pb(sam, 'Skip')).toBeInViewport({ ratio: 1 });
		await worker.stop();
	});
});
