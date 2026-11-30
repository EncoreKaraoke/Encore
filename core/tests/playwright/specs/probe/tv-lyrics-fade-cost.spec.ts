// #1068: the reel's edge fade costs no frames on a TV that renders in software (this suite runs --disable-gpu).
// Idle playback with the bouncing ball, against the same page with the fade removed. On main the fade dropped
// ~50 frames per 2.6 s window and the page without it none.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { readySong, queueReady } from '../../world/actors';
import { SEL } from '../../world/selectors';
import type { Page, TestInfo } from '@playwright/test';

const NO_FADE = '.lyrics .viewport{mask-image:none!important;-webkit-mask-image:none!important}';

/** Frames dropped per 2.6 s window, off the rAF cadence, the windows alternating with and without the fade so
 *  the host's own load falls on both alike. */
const dropped = (tv: Page) =>
	tv.evaluate(async (noFade) => {
		const out = { fade: [] as number[], none: [] as number[] };
		const off = Object.assign(document.createElement('style'), { textContent: noFade });
		for (let w = 0; w < 6; w++) {
			if (w % 2) document.head.append(off);
			else off.remove();
			let last = 0;
			let miss = 0;
			const end = performance.now() + 2600;
			await new Promise<void>((done) => {
				const tick = (t: number) => {
					if (last) miss += Math.max(0, Math.round((t - last) / (1000 / 60)) - 1);
					last = t;
					if (t < end) requestAnimationFrame(tick);
					else done();
				};
				requestAnimationFrame(tick);
			});
			(w % 2 ? out.none : out.fade).push(miss);
		}
		off.remove();
		return out;
	}, NO_FADE);

async function frame(tv: Page, testInfo: TestInfo, name: string) {
	const path = testInfo.outputPath(`${name}.png`);
	await tv.screenshot({ path });
	await testInfo.attach(name, { path, contentType: 'image/png' });
}

test('#1068 · the lyrics edge fade drops no frames in software rendering, and the ball still bounces', async ({
	browser,
	world
}, testInfo) => {
	test.setTimeout(180_000);
	const worker = await startFakeWorker(world, { seconds: 60 });
	try {
		const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
		await ctx.addCookies([world.tvCookie]);
		const tv = await ctx.newPage();
		await tv.goto(`/tv?room=${encodeURIComponent(world.code)}`);
		await tv.locator(SEL.tvConnected).waitFor({ state: 'attached', timeout: 15_000 });
		const ana = await world.openPhone('Ana');
		await world.becomeHost(ana);
		await ana.request.put('/api/settings/room', { data: { lyricsHighlight: 'word', lyricsBall: 'bounce' } });
		await readySong(world, ana, 'caroline');
		await queueReady(ana, 'caroline');
		await expect(tv.locator(SEL.lyricsRowCurrent)).toBeVisible({ timeout: 30_000 });
		await expect(tv.locator(`${SEL.ball}.bounce`)).toHaveCount(1, { timeout: 15_000 });

		// The bounce, paused at each end: the dot rests on the word, then rises 0.35em.
		// The ball mounts only under an active word, so each read waits for one.
		const seek = (ms: number) =>
			tv.evaluate((t) => {
				const b = document.querySelector('.lyrics .ball');
				const [a] = b?.getAnimations() ?? [];
				if (!b || !a) return null;
				a.pause();
				a.currentTime = t;
				return parseFloat(getComputedStyle(b).backgroundPositionY);
			}, ms);
		for (const [at, y, name] of [
			[0, 100, 'tv-1920-ball-rest'],
			[500, 0, 'tv-1920-ball-top']
		] as const) {
			await expect.poll(() => seek(at), { message: `the dot at ${at} ms` }).toBe(y);
			await frame(tv, testInfo, name);
		}
		await tv.evaluate(() =>
			document
				.querySelector('.lyrics .ball')
				?.getAnimations()
				.forEach((a) => a.play())
		);

		// The song's first seconds drop frames with or without the fade (the reel arriving, the first rows), so they
		// are left out of both.
		await tv.waitForTimeout(5_000);
		const { fade, none } = await dropped(tv);
		const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
		const report = `dropped per 2.6 s: fade ${fade.join('/')} · no fade ${none.join('/')}`;
		testInfo.annotations.push({ type: 'frames', description: report });
		console.log(`#1068 ${report}`);
		// Slack for a loaded host, which drops frames either way; main's fade dropped ~50 a window over none.
		expect(sum(fade), report).toBeLessThanOrEqual(sum(none) * 1.3 + 6);
	} finally {
		await worker.stop();
	}
});
