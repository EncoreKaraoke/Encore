// T-09 §11.3 (TVS-38) on the room's real path into T-09: the lobby, then a host's phase pick (#4283). T-09.perf.ts
// changes phase inside T-09 on fixtures; this one runs a real room, so it also covers the lobby's power-down, the
// lazy T-09 mounting, the veil and the sign's catch. Both CPU rates: 0 long tasks, 0 frames over 50 ms, median 60 fps,
// p5 55 fps, no layout in rAF.
import { test, expect } from '../../world/fixtures';
import { tvPerf, TV_DPR, TV_RATES, TV_VIEWPORT } from '../../world/tv';

/** The host's pick lands this far into the traced window, so the lobby before it is measured too. */
const PICK_AFTER_MS = 2_500;

for (const rate of TV_RATES)
	test(`T-09 from the lobby on a host's phase pick at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
		test.setTimeout(120_000);
		const host = await world.openPhone('Host');
		await world.becomeHost(host);
		const pick = async (phase: 'peak' | 'warmup') => {
			const res = await host.request.put('/api/room/phase', { data: { phase } });
			expect(res.ok(), `PUT /api/room/phase ${phase}: ${res.status()}`).toBe(true);
		};
		const ctx = await browser.newContext({
			viewport: TV_VIEWPORT,
			deviceScaleFactor: TV_DPR,
			baseURL: world.baseURL,
			reducedMotion: 'no-preference'
		});
		try {
			// The room's screen: the phase scene is the main TV's.
			await ctx.addCookies([world.tvCookie]);
			// Peak first, and its own 8 s scene waited out, so the trace starts in the lobby.
			await pick('peak');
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
			await expect(page.locator('main.scene')).toHaveAttribute('data-screen', /^T-0[12]$/, { timeout: 20_000 });
			const failures = await tvPerf(page, {
				seconds: 6,
				rate,
				state: 'T-09-from-lobby',
				testInfo,
				during: () => page.waitForTimeout(PICK_AFTER_MS).then(() => pick('warmup'))
			});
			await expect(page.locator('main.scene[data-screen="T-09"]')).toBeVisible();
			expect(failures, failures.join('\n')).toEqual([]);
		} finally {
			await ctx.close();
		}
	});
