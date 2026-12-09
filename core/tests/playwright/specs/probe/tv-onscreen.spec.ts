// #2558 (D-44 `tvOnScreen` on the new TV), previewed, in a real room: a phone saves the room's On screen rows and the
// new TV redraws from the `room.patch` at once, mid-song (T-04's band and cheer lane). The defaults at a long song are
// tests/playwright/specs/tv/tv-onscreen.spec.ts (a fixture room; the fake worker's songs are 8 s, all "near the end").
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { TV_VIEWPORT } from '../../world/tv';
import { DEMO_LIBRARY } from '../../world/seed';
import { soundOn } from '../../world/tv-room';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';

const STAGE = 'main.scene[data-screen="T-04"]';

async function save(phone: Page, tvOnScreen: Record<string, unknown>) {
	const res = await phone.request.put('/api/room/settings', { data: { patch: { tvOnScreen } } });
	expect(res.status(), `PUT /api/room/settings ${JSON.stringify(tvOnScreen)}`).toBe(200);
}

test('mid-song: each On screen row saved from a phone redraws the stage at once', async ({ browser, world }) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world, { seconds: 60 });
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	try {
		const theo = await world.openPhone('Theo');
		const jo = await world.openPhone('Jo');
		await ctx.addInitScript(soundOn);
		const tv = await ctx.newPage();
		await tv.goto('/tv?ui=next');
		await readySong(world, theo, 'caroline');
		await readySong(world, jo, 'bohemian');
		await queueReady(theo, 'caroline');
		await expect(tv.locator(STAGE)).toBeVisible({ timeout: 60_000 });
		// Paused, so the 8 s song holds the stage up while the rows change.
		await sendPlayerCommand(jo, { cmd: 'pause' });
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);
		// A turn next, so the band has a Next up to show: with none it shows nothing (#4304).
		await queueReady(jo, 'bohemian');
		const band = tv.locator(`${STAGE} footer`);
		await expect(band.locator('.track')).toHaveCount(1);
		await expect(band.locator('.join .qr')).toHaveCount(0);
		await expect(tv.locator(`${STAGE} .lane .foot`)).toHaveCount(1);

		await save(theo, { qr: 'always', next: 'always', progress: false, cheers: false });
		await expect(band.locator('.join .qr')).toBeVisible();
		await expect(band.locator('.next')).toHaveAttribute('data-mode', 'always');
		await expect(band.locator('.next')).toBeVisible();
		await expect(band.locator('.track')).toHaveCount(0);
		await expect(tv.locator(`${STAGE} .lane .foot`)).toHaveCount(0);
		// The lane keeps its box, so the lyrics never move.
		await expect(tv.locator(`${STAGE} .lane`)).toHaveCount(1);

		await save(jo, { qr: 'off', code: false, next: 'off', progress: true });
		await expect(band.locator('.join')).toHaveCount(0);
		await expect(band.locator('.next')).toHaveCount(0);
		await expect(band.locator('.track')).toHaveCount(1);
	} finally {
		await ctx.close();
		await worker.stop();
	}
});

test.describe('the song on stage first in line', () => {
	// A 60 s Sweet Caroline, so the pill keeps its Next up look ("Get ready" takes it near the end).
	test.use({
		demoLibrary: [
			DEMO_LIBRARY.map((t) => (t.file === 'sweet-caroline.wav' ? { ...t, seconds: 60 } : t)),
			{ scope: 'test' }
		]
	});

	test('is named "Then again", not the turn behind it the server plays later (#4493, #4498)', async ({
		browser,
		world
	}) => {
		test.setTimeout(180_000);
		const worker = await startFakeWorker(world, { seconds: 60 });
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
		try {
			const theo = await world.openPhone('Theo');
			const jo = await world.openPhone('Jo');
			const mina = await world.openPhone('Mina');
			await ctx.addInitScript(soundOn);
			const tv = await ctx.newPage();
			await tv.goto('/tv?ui=next');
			await readySong(world, theo, 'caroline');
			await readySong(world, mina, 'bohemian');
			await queueReady(theo, 'caroline');
			await expect(tv.locator(STAGE)).toBeVisible({ timeout: 60_000 });
			await sendPlayerCommand(jo, { cmd: 'pause' });
			await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);
			await save(theo, { next: 'always' });
			// The line: [Jo · Sweet Caroline, Mina · Bohemian Rhapsody]. The server plays Jo next, so Jo is named.
			await queueReady(jo, 'caroline');
			await queueReady(mina, 'bohemian');
			const next = tv.locator(`${STAGE} footer .next`);
			await expect(next).toBeVisible();
			await expect(next).not.toHaveAttribute('data-soon');
			await expect(next.locator('.label[data-look="next"]')).toHaveText('Then again');
			await expect(next).toContainText('Jo');
			await expect(next).not.toContainText('Mina');
			// End to end: Jo's phone agrees (On deck), and when the song ends it is Jo's turn that starts.
			await jo.goto('/turn');
			await expect(jo.locator('[data-turn-screen="deck"]')).toBeVisible({ timeout: 20_000 });
			await sendPlayerCommand(theo, { cmd: 'skip' });
			await expect(jo.locator('[data-screen="G-24"]').getByRole('heading', { level: 1 })).toHaveText("You're up, Jo!", {
				timeout: 40_000
			});
			await expect(tv.locator('main.scene[data-screen="T-03"]')).toContainText('Jo', { timeout: 20_000 });
		} finally {
			await ctx.close();
			await worker.stop();
		}
	});
});
