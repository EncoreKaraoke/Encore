// ENC-NOW-127 (G-27; D-06, R3-05, DS-14): reactions in the drawer's song card on a real build, previewed (DL-BLD-58),
// in a real room: Zed sings (the 8 s seed song, so each test opens the TV only when its phones are in place) and Fay,
// with no turn, cheers. Frames on the socket are read straight off the page's WebSocket.
// shortcut: no fixtures run in this build, so AT-01, AT-02 and AT-04 (`?at=` viewports and parity pairs) land with
// the fixture-backed screens; AT-10's pure part is cheer-room.test.ts.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { readySong, queueReady } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { startStage } from '../../world/playback';

const CARD = '[data-region="song-card"]';
const RX = '[data-region="reactions"]';
const rx = (page: Page, name: RegExp) => page.locator(RX).getByRole('button', { name });

/** Zed's song ready and queued, a browsing phone for Fay, both on Discover; the TV is opened by the test. */
async function room(world: World, fan = 'Fay') {
	// 30 s, not the 8 s seed: the singer's ripple is read on their Singing sheet, which goes when the song ends.
	const worker = await startFakeWorker(world, { seconds: 30 });
	const zed = await world.openPhone('Zed');
	await readySong(world, zed, 'caroline');
	await queueReady(zed, 'caroline');
	const fay = await world.openPhone(fan);
	const reacts: { kind?: string; turnId?: string }[] = [];
	fay.on('websocket', (ws) => {
		if (!ws.url().includes('role=phone')) return;
		ws.on('framesent', (f) => {
			try {
				const m = JSON.parse(String(f.payload)) as { t?: string; op?: { op?: string; kind?: string } };
				if (m.t === 'cmd' && m.op?.op === 'react') reacts.push(m.op);
			} catch {
				// not JSON
			}
		});
	});
	for (const p of [zed, fay]) {
		await p.setViewportSize({ width: 390, height: 760 });
		await p.goto('/');
		await p.waitForLoadState('networkidle');
	}
	return { worker, zed, fay, reacts };
}

/** Open the drawer from the pill's handle: someone not in the line lands on the song card at /now. */
async function openCard(page: Page) {
	await page.locator('[data-region="nowbar"] .handle').click();
	await expect(page).toHaveURL(/\/now$/);
	await expect(page.locator(CARD)).toBeVisible();
}

const SINGING = '[data-turn-screen="singing"]';
/** The singer's bar opens their Singing sheet, not the drawer (#5495): over the page it is on, whose URL stays
 *  (#5515). */
async function openSinging(page: Page) {
	const url = page.url();
	await page.locator('[data-region="nowbar"] .open').click();
	await expect(page.locator(SINGING)).toBeVisible();
	expect(page.url()).toBe(url);
}

test.describe('previewed', () => {
	test('G-27-AT-06, AT-07, AT-03, AT-05: one react per tap, "Sent: Clap"; the 6th tap in 3 s rests on Nice!; the singer gets the ripple', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const { worker, zed, fay, reacts } = await room(world);
		await world.openTv();
		await openCard(fay);
		const clap = fay.locator(RX).getByRole('button', { name: /^Clap for Zed/ });
		await expect(clap).toBeVisible({ timeout: 10_000 });
		const entries = await fay.evaluate(() => history.length);

		// AT-05's singer, on the Singing sheet their bar opens (#5495).
		await openSinging(zed);
		await clap.click();
		await expect.poll(() => reacts.length).toBe(1);
		expect(reacts[0]).toMatchObject({ kind: 'clap' });
		await expect(fay.locator(`${RX} [role="status"]`)).toHaveText('Sent: Clap');
		// AT-05: the singer sees who cheered, never the buttons. The row's "·" is DotLine's CSS, not text.
		await expect(zed.locator(`${SINGING} [data-region="turn-cheers"]`)).toContainText(/1 person cheered.*Fay just now/);
		await expect(zed.locator(RX)).toHaveCount(0);
		// The seed song has no artist: the sheet's song row has no second line (no stray dot, no empty artist), and a
		// phone that isn't singing reads the singer's name alone on its card.
		const song = zed.locator(`${SINGING} [data-region="turn-song"]`);
		await expect(song.locator('.title')).toBeVisible();
		await expect(song.locator('.artist')).toHaveCount(0);
		await expect(song).not.toContainText('·');
		await expect(fay.locator(`${CARD} .tx p`)).toHaveText('Zed');

		// Four more make five in 3 s: the fifth rests the button; a sixth sends nothing. Resting is aria-disabled, not
		// disabled, so the focus the taps put on it stays there.
		for (let i = 0; i < 4; i++) await clap.click();
		const nice = rx(fay, /^Nice!/);
		await expect(nice).toHaveAttribute('aria-disabled', 'true');
		await expect(nice).toBeFocused();
		// Playwright waits on aria-disabled as on disabled; force lands the tap now, while it rests.
		await nice.click({ force: true });
		await fay.waitForTimeout(300);
		expect(reacts.length).toBe(5);
		await expect(fay.locator(RX).getByRole('button', { name: /^Clap for Zed/ })).toBeEnabled({ timeout: 3_000 });
		expect(await fay.evaluate(() => history.length)).toBe(entries);

		await worker.stop();
	});

	test('G-27-AT-08, AT-09: +4 by keyboard, kept for the session; reduced motion: Love starts no animation, still announced', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const { worker, fay, reacts } = await room(world, 'Gus');
		await fay.emulateMedia({ reducedMotion: 'reduce' });
		await world.openTv();
		await openCard(fay);
		const more = fay.locator(RX).getByRole('button', { name: /More reactions/ });
		await expect(more).toBeVisible({ timeout: 10_000 });
		await more.focus();
		await fay.keyboard.press('Enter');
		const toggle = fay.locator(`${RX} [aria-expanded]`);
		await expect(toggle).toHaveAttribute('aria-expanded', 'true');
		// The four follow the toggle in tab order.
		for (const name of ['Love', 'On fire', 'Star', 'Again!']) {
			await fay.keyboard.press('Tab');
			await expect(fay.locator(RX).getByRole('button', { name: new RegExp(`^${name} for Zed`) })).toBeFocused();
		}

		// AT-09: Love sends, announces, and runs no animation under reduced motion.
		await rx(fay, /^Love for Zed/).click();
		await expect.poll(() => reacts.map((r) => r.kind)).toEqual(['love']);
		await expect(fay.locator(`${RX} [role="status"]`)).toHaveText('Sent: Love');
		const running = await fay.evaluate(
			(sel) =>
				document
					.getAnimations()
					.filter((a) => document.querySelector(sel)?.contains((a.effect as KeyframeEffect | null)?.target ?? null))
					.filter((a) => Number(a.effect?.getTiming().duration) > 1).length,
			RX
		);
		expect(running).toBe(0);

		await toggle.focus();
		await fay.keyboard.press('Enter');
		await expect(toggle).toHaveAttribute('aria-expanded', 'false');
		await expect(toggle).toBeFocused();
		await expect(fay.locator(RX).getByRole('button', { name: /^Love for/ })).toHaveCount(0);
		// Open it again, reload: still open (sessionStorage, the same tab).
		await fay.keyboard.press('Enter');
		await fay.keyboard.press('Escape');
		await fay.reload();
		await openCard(fay);
		await expect(fay.locator(`${RX} [aria-expanded]`)).toHaveAttribute('aria-expanded', 'true');
		await worker.stop();
	});

	test('G-27-AT-12 (offline): no Clap on the pill; the card keeps its reactions, disabled', async ({ world }) => {
		test.setTimeout(120_000);
		const { worker, fay, zed } = await room(world, 'Ivy');
		await world.openTv();
		// Zed's song came on stage before the TV, so it held at its start (#5513): his Start plays it.
		await startStage(zed);
		await expect(fay.locator('[data-region="nowbar"]').getByRole('button', { name: /^Clap for/ })).toBeVisible({
			timeout: 10_000
		});
		await openCard(fay);
		await fay.context().setOffline(true);
		await expect(fay.locator(RX).getByRole('button', { name: /^Clap for Zed/ })).toBeDisabled({ timeout: 6_000 });
		await fay.keyboard.press('Escape');
		// The banner says "Reconnecting…" now; the bar only keeps your place (#4080).
		await expect(fay.locator('[data-region="conn-banner"]')).toContainText('Reconnecting…', { timeout: 6_000 });
		await expect(fay.locator('[data-region="nowbar"]').getByRole('button', { name: /^Clap for/ })).toHaveCount(0);
		await fay.context().setOffline(false);
		await worker.stop();
	});

	// The PR's frames and GIF: CHEER_SHOTS=<dir> writes them; any other run skips this.
	test('frames and motion: the card closed and open at 390 and 320, the ripple, and a GIF of cheering', async ({
		world,
		browser
	}) => {
		const dir = process.env.CHEER_SHOTS;
		test.skip(!dir, 'CHEER_SHOTS not set');
		test.setTimeout(180_000);
		const worker = await startFakeWorker(world);
		const zed = await world.openPhone('Zed');
		await readySong(world, zed, 'caroline');
		await queueReady(zed, 'caroline');
		const ctx = await browser.newContext({
			baseURL: world.baseURL,
			viewport: { width: 390, height: 700 },
			recordVideo: { dir: dir!, size: { width: 390, height: 700 } }
		});
		const rec = await ctx.newPage();
		await world.joinAs(rec, 'Jo');
		await rec.goto('/');
		await zed.goto('/');
		await rec.waitForLoadState('networkidle');
		await world.openTv();
		await openCard(rec);
		const clap = rec.locator(RX).getByRole('button', { name: /^Clap for Zed/ });
		await expect(clap).toBeVisible({ timeout: 10_000 });
		await rec.waitForTimeout(500);
		await clap.click();
		await rec.waitForTimeout(700);
		await rx(rec, /More reactions/).click();
		await rec.waitForTimeout(600);
		await rx(rec, /^On fire for Zed/).click();
		await rec.waitForTimeout(700);
		for (let i = 0; i < 3; i++) await clap.click();
		await rec.waitForTimeout(1_200);
		await rec.screenshot({ path: `${dir}/open-nice-390.png` });
		const video = rec.video()!;
		await rx(rec, /Fewer reactions/).click();
		await rec.screenshot({ path: `${dir}/closed-390.png` });
		await rec.setViewportSize({ width: 320, height: 640 });
		await rec.waitForTimeout(300);
		await rec.screenshot({ path: `${dir}/closed-320.png` });
		await rx(rec, /More reactions/).click();
		await rec.screenshot({ path: `${dir}/open-320.png` });
		await openSinging(zed);
		await expect(zed.locator(`${SINGING} [data-region="turn-cheers"]`)).toContainText('cheered');
		await zed.screenshot({ path: `${dir}/ripple-390.png` });
		await ctx.close();
		await video.saveAs(`${dir}/cheer.webm`);
		await worker.stop();
	});
});
