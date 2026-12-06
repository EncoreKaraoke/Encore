// THE TV'S CHEERS (#1467), on the new TV's T-04 cheer lane (C11 CheerLayer): stills at 1920x1080 and 1280x720
// mid-burst, and a real-time recording at 1080p with and without reduced motion. Evidence for the PR.
// `CHEERS_SHOTS_OUT=<dir>` writes the files there.
// Dropped from the old TV's version: three discs in the lane at once. The new lane flies one chip at a time and the
// cheers that came meanwhile ride on it as "+N" (TVS-24), so that is what the stills wait for. The room is built here
// rather than by world/reactions.ts's `stage`, which reads the old TV's markup and the old phone's cheer tray.
import { test, expect } from '../../world/fixtures';
import { putRoom, rawReact } from '../../world/reactions';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong } from '../../world/actors';
import { soundOn } from '../../world/sound-on';
import type { Browser, Page } from '@playwright/test';
import type { World } from '../../world/fixtures';
import { mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

/** The server's bucket refills in about this long, so each burst gets the full three per phone. */
const REFILL_MS = 3_200;
/** Cheers per phone in a burst: the bucket's three. */
const PER_PHONE = 3;

async function openTv(browser: Browser, world: World, w: number, h: number, reduce: boolean, video?: string) {
	const ctx = await browser.newContext({
		viewport: { width: w, height: h },
		baseURL: world.baseURL,
		reducedMotion: reduce ? 'reduce' : 'no-preference',
		...(video ? { recordVideo: { dir: video, size: { width: 960, height: 540 } } } : {})
	});
	await ctx.addCookies([world.tvCookie]);
	await ctx.addInitScript(soundOn);
	const page = await ctx.newPage();
	await page.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
	const root = page.locator('[data-ui="enc-tv"]');
	await expect(root).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
	await expect(root).toHaveAttribute('data-screen', 'T-04', { timeout: 25_000 });
	await page.mouse.move(1, 1);
	await page.evaluate(() => document.fonts.ready.then(() => true));
	return page;
}

/** Every fan's bucket at once, each kind in turn. */
const burst = (fans: Page[]) =>
	Promise.all(fans.map((f) => Promise.all(['clap', 'love', 'fire'].slice(0, PER_PHONE).map((k) => rawReact(f, k)))));

test('the TV cheers: stills and recordings', async ({ world, browser }, testInfo) => {
	test.setTimeout(240_000);
	const out = process.env.CHEERS_SHOTS_OUT ?? testInfo.outputDir;
	mkdirSync(out, { recursive: true });
	// Stems long enough that the song is still on stage for every still and both recordings.
	const worker = await startFakeWorker(world, { seconds: 120 });
	try {
		const star = await world.openPhone('Star');
		const fans = [await world.openPhone('Fan 1', { stop: 10 }), await world.openPhone('Fan 2', { stop: 1 })];
		await putRoom(star, { songIntroEnabled: false });
		await readySong(world, star, 'caroline');
		await queueReady(star, 'caroline');
		for (const [w, h] of [
			[1920, 1080],
			[1280, 720]
		] as const) {
			const tv = await openTv(browser, world, w, h, false);
			await tv.waitForTimeout(REFILL_MS);
			await burst(fans);
			const chip = tv.locator('[data-screen="T-04"] [data-cheer]');
			await expect(chip).toBeAttached({ timeout: 10_000 });
			await expect(tv.locator('[data-screen="T-04"] [data-cheer] .more')).toBeAttached({ timeout: 10_000 });
			await tv.waitForTimeout(500);
			await tv.screenshot({ path: join(out, `tv-cheers-${h}.png`) });
			await tv.context().close();
		}
		for (const reduce of [false, true]) {
			const dir = join(out, 'video');
			const tv = await openTv(browser, world, 1920, 1080, reduce, dir);
			await tv.waitForTimeout(REFILL_MS);
			await burst(fans);
			await tv.waitForTimeout(7_000);
			const video = tv.video()!;
			await tv.context().close();
			renameSync(await video.path(), join(dir, `tv-cheers${reduce ? '-reduced' : ''}.webm`));
		}
	} finally {
		await worker.stop();
	}
});
