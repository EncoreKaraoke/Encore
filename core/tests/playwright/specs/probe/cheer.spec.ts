// ENC-NOW-127 (G-27; D-06, R3-05, DS-14): cheers on Now's song card on a real build, previewed (DL-BLD-58), in a real
// room: Zed sings (the 8 s seed song, so each test opens the TV only when its phones are in place) and Fay, with no turn,
// cheers. Frames on the socket are read straight off the page's WebSocket. The phone's drawer, with its +4 accordion, is
// gone (ENC-NGBE-090): the card's row is Now's cheers row (ENC-NGNOW-006), so AT-08's +4 has no counterpart here.
// shortcut: no fixtures run in this build, so AT-01, AT-02 and AT-04 (`?at=` viewports and parity pairs) land with
// the fixture-backed screens; AT-10's pure part is cheer-room.test.ts.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { readySong, queueReady } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { startStage } from '../../world/playback';

const CARD = '[data-region="song-card"]';
const RX = '[data-region="reactions"]';
const CHEERS = '[data-region="cheers-row"]';
const ch = (page: Page, name: RegExp) => page.locator(CHEERS).getByRole('button', { name });

/** Zed's song ready and queued, a browsing phone for Fay, both on Discover; the TV is opened by the test. */
async function room(world: World, fan = 'Fay') {
	// 30 s, not the 8 s seed: the singer's ripple is read on their Singing sheet, which goes when the song ends.
	const worker = await startFakeWorker(world, { seconds: 30 });
	const zed = await world.openPhone('Zed');
	await readySong(world, zed, 'caroline');
	await queueReady(zed, 'caroline');
	const fay = await world.openPhone(fan);
	const reacts: { kind?: string; turnId?: string; n?: number }[] = [];
	fay.on('websocket', (ws) => {
		if (!ws.url().includes('role=phone')) return;
		ws.on('framesent', (f) => {
			try {
				const m = JSON.parse(String(f.payload)) as { t?: string; op?: { op?: string; kind?: string; n?: number } };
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

/** The pill's handle pushes Now: someone not in the line lands on its song card. */
async function openNow(page: Page) {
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
	test('G-27-AT-06, AT-03, AT-05, AT-CH-05: one react per tap; more taps never rest it; the singer gets the ripple', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const { worker, zed, fay, reacts } = await room(world);
		await world.openTv();
		await openNow(fay);
		const clap = ch(fay, /^Clap for Zed/);
		await expect(clap).toBeVisible({ timeout: 10_000 });
		const entries = await fay.evaluate(() => history.length);

		// AT-05's singer, on the Singing sheet their bar opens (#5495).
		await openSinging(zed);
		await clap.click();
		await expect.poll(() => reacts.length).toBe(1);
		expect(reacts[0]).toMatchObject({ kind: 'clap' });
		// Now's cheers row toasts no cheer of its own (NEW-01): the halo on the pressed one is the answer.
		// AT-05: the singer sees who cheered, never the buttons. The row's "·" is DotLine's CSS, not text.
		await expect(zed.locator(`${SINGING} [data-region="turn-cheers"]`)).toContainText(/1 person cheered.*Fay just now/);
		await expect(zed.locator(`${RX}, ${CHEERS}`)).toHaveCount(0);
		// The seed song has no artist: the sheet's song row has no second line (no stray dot, no empty artist), and a
		// phone that isn't singing reads the singer's name alone on its card.
		const song = zed.locator(`${SINGING} [data-region="turn-song"]`);
		await expect(song.locator('.title')).toBeVisible();
		await expect(song.locator('.artist')).toHaveCount(0);
		await expect(song).not.toContainText('·');
		await expect(fay.locator(CARD)).toContainText('Zed');

		// AT-CH-05 (NEW-08): five more in a row all go (batched into fewer ops, each carrying `n`); nothing rests.
		for (let i = 0; i < 5; i++) await clap.click();
		await expect.poll(() => reacts.reduce((a, r) => a + (r.n ?? 1), 0)).toBe(6);
		await expect(clap).toBeEnabled();
		await expect(clap).toBeFocused();
		expect(await fay.evaluate(() => history.length)).toBe(entries);

		await worker.stop();
	});

	test('G-27-AT-09: reduced motion: Love, by keyboard, sends and starts no animation', async ({ world }) => {
		test.setTimeout(120_000);
		const { worker, fay, reacts } = await room(world, 'Gus');
		await fay.emulateMedia({ reducedMotion: 'reduce' });
		await world.openTv();
		await openNow(fay);
		const love = ch(fay, /^Love for Zed/);
		await expect(love).toBeVisible({ timeout: 10_000 });
		await love.focus();
		await fay.keyboard.press('Enter');
		await expect.poll(() => reacts.map((r) => r.kind)).toEqual(['love']);
		const running = await fay.evaluate(
			(sel) =>
				document
					.getAnimations()
					.filter((a) => document.querySelector(sel)?.contains((a.effect as KeyframeEffect | null)?.target ?? null))
					.filter((a) => Number(a.effect?.getTiming().duration) > 1).length,
			CHEERS
		);
		expect(running).toBe(0);
		await worker.stop();
	});

	test('G-27-AT-12 (offline): no Clap on the pill; Now’s card keeps its cheers, disabled', async ({ world }) => {
		test.setTimeout(120_000);
		const { worker, fay, zed } = await room(world, 'Ivy');
		await world.openTv();
		// Zed's song came on stage before the TV, so it held at its start (#5513): his Start plays it.
		await startStage(zed);
		await expect(fay.locator('[data-region="nowbar"]').getByRole('button', { name: /^Clap for/ })).toBeVisible({
			timeout: 10_000
		});
		await openNow(fay);
		await fay.context().setOffline(true);
		await expect(fay.locator(CHEERS).getByRole('button', { name: /^Clap for Zed/ })).toBeDisabled({ timeout: 6_000 });
		await fay.goBack();
		// The banner says "Reconnecting…" now; the bar only keeps your place (#4080).
		await expect(fay.locator('[data-region="conn-banner"]')).toContainText('Reconnecting…', { timeout: 6_000 });
		await expect(fay.locator('[data-region="nowbar"]').getByRole('button', { name: /^Clap for/ })).toHaveCount(0);
		await fay.context().setOffline(false);
		await worker.stop();
	});
	// The drawer's frames and GIF at 390 and 320 (CHEER_SHOTS) went with the phone's drawer (ENC-NGBE-090).
});
