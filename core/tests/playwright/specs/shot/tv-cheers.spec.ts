// THE TV'S CHEERS (#1467): stills at 1920x1080 and 1280x720 mid-burst, and a real-time recording at 1080p with
// and without reduced motion. Evidence for the PR; `probe/reactions-lane` holds the rules.
// `CHEERS_SHOTS_OUT=<dir>` writes the files there.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { burst, stage } from '../../world/reactions';
import type { Browser } from '@playwright/test';
import type { World } from '../../world/fixtures';
import { mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

/** The server's bucket refills in about this long, so each burst gets the full three per phone. */
const REFILL_MS = 3_200;

async function openTv(browser: Browser, world: World, w: number, h: number, reduce: boolean, video?: string) {
	const ctx = await browser.newContext({
		viewport: { width: w, height: h },
		baseURL: world.baseURL,
		reducedMotion: reduce ? 'reduce' : 'no-preference',
		...(video ? { recordVideo: { dir: video, size: { width: 960, height: 540 } } } : {})
	});
	await ctx.addCookies([world.tvCookie]);
	const page = await ctx.newPage();
	await page.goto(`/tv?room=${encodeURIComponent(world.code)}`);
	await page.locator(SEL.tvConnected).waitFor({ state: 'attached' });
	await expect(page.locator(SEL.lyricsRow).first()).toBeAttached({ timeout: 25_000 });
	await page.mouse.move(1, 1);
	await page.evaluate(() => document.fonts.ready.then(() => true));
	return page;
}

test('the TV cheers: stills and recordings', async ({ world, browser }, testInfo) => {
	test.setTimeout(240_000);
	const out = process.env.CHEERS_SHOTS_OUT ?? testInfo.outputDir;
	mkdirSync(out, { recursive: true });
	const room = await stage(world, 2);
	try {
		await room.tv.context().close();
		for (const [w, h] of [
			[1920, 1080],
			[1280, 720]
		]) {
			const tv = await openTv(browser, world, w, h, false);
			await tv.waitForTimeout(REFILL_MS);
			await burst(room.fans);
			await expect(tv.locator(SEL.tvReaction).nth(2)).toBeAttached({ timeout: 10_000 });
			await tv.waitForTimeout(1_200);
			await tv.screenshot({ path: join(out, `tv-cheers-${h}.png`) });
			await tv.context().close();
		}
		for (const reduce of [false, true]) {
			const dir = join(out, 'video');
			const tv = await openTv(browser, world, 1920, 1080, reduce, dir);
			await tv.waitForTimeout(REFILL_MS);
			await burst(room.fans);
			await tv.waitForTimeout(7_000);
			const video = tv.video()!;
			await tv.context().close();
			renameSync(await video.path(), join(dir, `tv-cheers${reduce ? '-reduced' : ''}.webm`));
		}
	} finally {
		await room.worker.stop();
	}
});
