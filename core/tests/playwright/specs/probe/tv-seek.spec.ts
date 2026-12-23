// #2154 (the TV switch): a seek moves the new TV's song. Paused, the room's TV goes to the new place at once (its
// audio and its progress), not only once the song plays again. Playing, a seek right at the song's
// start lands too.
import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';
import { playedMedia, trackMedia } from '../../world/media';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';
import { DEMO_LIBRARY } from '../../world/seed';

const STAGE = 'main.scene[data-screen="T-04"]';
const TARGET = 30;
// Songs as long as the fake worker's 60 s stems: no playhead runs past a song's length (#3982), so on the seeded 8 s
// song a seek to 30 s held the TV at 8.
test.use({ demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: 60 })), { scope: 'test' }] });

async function openRoomTv(ctx: BrowserContext, cookie: Parameters<BrowserContext['addCookies']>[0][number]) {
	await ctx.addCookies([cookie]);
	await ctx.addInitScript(soundOn);
	await trackMedia(ctx);
	const page = await ctx.newPage();
	await page.goto('/tv?ui=next');
	return page;
}

const songAt = async (tv: Page) => (await playedMedia(tv))[0]?.currentTime ?? -1;
/** Where the progress bar stands, in seconds of the 60 s song: stopped, its fill is a still scaleX (DL-OWN-24: no time). */
const shownAt = (tv: Page) =>
	tv
		.locator(`${STAGE} header.band .thread .fill`)
		.evaluate((el) =>
			Math.round(Number(/scaleX\(([\d.]+)\)/.exec((el as HTMLElement).style.transform)?.[1] ?? -1) * 60)
		);

test('a seek while paused moves the TV at once: its audio and its progress', async ({ browser, world }) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world, { seconds: 60 });
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	try {
		const theo = await world.openPhone('Theo');
		const tv = await openRoomTv(ctx, world.tvCookie);
		await readySong(world, theo, 'caroline');
		await queueReady(theo, 'caroline');
		await expect(tv.locator(STAGE)).toBeVisible({ timeout: 60_000 });
		await expect.poll(() => songAt(tv), { timeout: 30_000 }).toBeGreaterThan(0.5);

		await sendPlayerCommand(theo, { cmd: 'pause' });
		await expect.poll(async () => (await playedMedia(tv))[0]?.paused).toBe(true);
		await sendPlayerCommand(theo, { cmd: 'seek', positionSec: TARGET });
		await expect.poll(async () => (await serverPlayback(world.baseURL)).state.positionSec).toBe(TARGET);

		// Still paused: the TV is at the new place without a play.
		await expect.poll(() => songAt(tv), { timeout: 5_000 }).toBeCloseTo(TARGET, 0);
		await expect.poll(() => shownAt(tv), { timeout: 5_000 }).toBe(TARGET);
		console.log(`paused seek: audio ${await songAt(tv)} s, shown ${await shownAt(tv)} s`);
		expect((await playedMedia(tv))[0]?.paused, 'the seek plays nothing').toBe(true);
	} finally {
		await ctx.close();
		await worker.stop();
	}
});

test('a seek right at the start of a playing song lands on the server and the TV', async ({ browser, world }) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world, { seconds: 60 });
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT });
	try {
		const theo = await world.openPhone('Theo');
		const tv = await openRoomTv(ctx, world.tvCookie);
		await readySong(world, theo, 'caroline');
		// The probe socket is open before the song, so the seek goes the moment the song plays.
		await sendPlayerCommand(theo, { cmd: 'noop' });
		await queueReady(theo, 'caroline');
		await expect.poll(() => songAt(tv), { timeout: 60_000, intervals: [20] }).toBeGreaterThan(0);
		const from = await songAt(tv);
		await sendPlayerCommand(theo, { cmd: 'seek', positionSec: TARGET });

		await expect
			.poll(async () => (await serverPlayback(world.baseURL)).state.positionSec, { timeout: 5_000 })
			.toBeGreaterThanOrEqual(TARGET);
		await expect.poll(() => songAt(tv), { timeout: 5_000 }).toBeGreaterThanOrEqual(TARGET);
		console.log(`playing seek from ${from} s: server ${(await serverPlayback(world.baseURL)).state.positionSec} s`);
	} finally {
		await ctx.close();
		await worker.stop();
	}
});
