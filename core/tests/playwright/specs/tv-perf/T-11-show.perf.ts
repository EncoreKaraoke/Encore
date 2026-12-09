// T-11 §11 perf (TVS-38) on the room's real path through So far: the lobby after one song, then the host's Show the
// night, T-11's 10 s (`soFarMs`) and the lobby back. T-11.perf.ts holds T-11 on a fixture; this one runs a real room,
// so it also covers the lobby going, T-11 mounting with its hum, and T-11 going. Both CPU rates: 0 long tasks, 0 frames
// over 50 ms, median 60 fps, p5 55 fps, no layout in rAF.
import { test, expect } from '../../world/fixtures';
import { readySong, singOnce } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { tvPerf, TV_DPR, TV_RATES, TV_VIEWPORT } from '../../world/tv';

/** The tap lands this far into the traced window, so the lobby before it is measured too. */
const SHOW_AFTER_MS = 1_000;

for (const rate of TV_RATES)
	test(`T-11 from the lobby and back on Show the night at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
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

			// The room's screen: T-11 is the main TV's.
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
			const scene = page.locator('main.scene');
			await expect(scene).toHaveAttribute('data-screen', /^T-0[12]$/, { timeout: 30_000 });
			// The tap, T-11 up, and the lobby back after its 10 s, all inside the window.
			const show = async () => {
				await page.waitForTimeout(SHOW_AFTER_MS);
				const res = await host.request.post('/api/room/night/show', { data: {} });
				expect(res.ok(), `POST /api/room/night/show: ${res.status()}`).toBe(true);
				await expect(page.locator('main.scene[data-screen="T-11"] [data-so-far]')).toBeVisible({ timeout: 5_000 });
				await expect(scene).toHaveAttribute('data-screen', /^T-0[12]$/, { timeout: 12_000 });
			};
			const failures = await tvPerf(page, { seconds: 14, rate, state: 'T-11-from-lobby', testInfo, during: show });
			expect(failures, failures.join('\n')).toEqual([]);
		} finally {
			await ctx.close();
			await worker.stop();
		}
	});
