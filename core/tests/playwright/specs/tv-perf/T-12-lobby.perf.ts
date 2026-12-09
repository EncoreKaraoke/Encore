// T-12 §11 perf (TVS-38) on the room's real path into the finale: the lobby after one song, then the host's End the
// night. T-12.perf.ts holds the reel on a fixture; this one runs a real room, so it also covers the lobby's power-down,
// T-12 mounting and its first card change. Both CPU rates: 0 long tasks, 0 frames over 50 ms, median 60 fps, p5 55 fps,
// no layout in rAF.
import { test, expect } from '../../world/fixtures';
import { readySong, singOnce } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { tvPerf, TV_DPR, TV_RATES, TV_VIEWPORT } from '../../world/tv';

/** The end lands this far into the traced window, so the lobby before it is measured too, and the first card change
 *  (5 s into the reel) is inside the 10 s window. */
const END_AFTER_MS = 1_000;

for (const rate of TV_RATES)
	test(`T-12 from the lobby on the host's End the night at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
		test.setTimeout(180_000);
		const worker = await startFakeWorker(world);
		const ctx = await browser.newContext({
			viewport: TV_VIEWPORT,
			deviceScaleFactor: TV_DPR,
			baseURL: world.baseURL,
			reducedMotion: 'no-preference'
		});
		try {
			const host = await world.openPhone('Alex');
			await world.becomeHost(host);
			// Manual phases: on auto, the clock's tick can move the room to the wall clock's phase, and T-09, mid-trace.
			expect((await host.request.put('/api/room/phase', { data: { mode: 'manual' } })).ok()).toBe(true);
			await readySong(world, host, 'caroline');
			await singOnce(host, 'caroline');

			// The room's screen: the finale is the main TV's.
			await ctx.addCookies([world.tvCookie]);
			const page = await ctx.newPage();
			await page.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
			// T-07, when headless Chromium leaves the sound context suspended (the world's openTv does the same press).
			const t07 = page.locator('[data-screen="T-07"] button');
			if (
				await t07.waitFor({ timeout: 1_500 }).then(
					() => true,
					() => false
				)
			)
				await t07.click();
			// The 8 s song is over: the lobby.
			await expect(page.locator('main.scene')).toHaveAttribute('data-screen', /^T-0[12]$/, { timeout: 30_000 });
			// The end, the finale up on its first card, and the second card in, all inside the window.
			const end = async () => {
				await page.waitForTimeout(END_AFTER_MS);
				const res = await host.request.post('/api/room/night/end', { data: { when: 'now' } });
				expect(res.ok(), `POST /api/room/night/end: ${res.status()}`).toBe(true);
				const fin = page.locator('main.scene[data-screen="T-12"] .fin');
				await expect(fin).toBeVisible({ timeout: 5_000 });
				const first = await fin.getAttribute('data-reel-card');
				await expect(fin).not.toHaveAttribute('data-reel-card', first!, { timeout: 7_000 });
			};
			const failures = await tvPerf(page, { seconds: 10, rate, state: 'T-12-from-lobby', testInfo, during: end });
			expect(failures, failures.join('\n')).toEqual([]);
		} finally {
			await ctx.close();
			await worker.stop();
		}
	});
