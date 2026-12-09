// T-01 §11 perf (TVS-38) on the room's real path: the TV on T-01 before the party starts, and two phones joining
// through the QR's own page. T-01.perf.ts loops the joined state on a fixture; this one runs a real room, so it also
// covers the join's own server round, "Joined" and the newcomer's chip in, and their 2 s hold out. Both CPU rates:
// 0 long tasks, 0 frames over 50 ms, median 60 fps, p5 55 fps, no layout in rAF.
import { test, expect } from '../../world/fixtures';
import { tvPerf, TV_DPR, TV_RATES, TV_VIEWPORT } from '../../world/tv';

// The party unstarted, so the TV stays on T-01 as phones join (T-01 §1).
test.use({ startParty: false });

/** When each phone joins, into the traced window: each "Joined" and its 2 s hold fit inside the 10 s. */
const JOIN_AT_MS = [1_000, 5_000];

for (const rate of TV_RATES)
	test(`T-01 as two phones join before the party starts at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
		test.setTimeout(180_000);
		const ctx = await browser.newContext({
			viewport: TV_VIEWPORT,
			deviceScaleFactor: TV_DPR,
			baseURL: world.baseURL,
			reducedMotion: 'no-preference'
		});
		try {
			// The room's screen: T-01 is the main TV's.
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
			const attract = page.locator('main.scene[data-screen="T-01"] .attract');
			await expect(attract).toHaveAttribute('data-state', 'default', { timeout: 30_000 });
			const joins = async () => {
				const start = Date.now();
				for (const [i, ms] of JOIN_AT_MS.entries()) {
					await page.waitForTimeout(Math.max(0, start + ms - Date.now()));
					const phone = await world.openPhone(`Guest ${i + 1}`);
					await expect(attract).toHaveAttribute('data-state', 'joined', { timeout: 3_000 });
					await expect(attract).toHaveAttribute('data-state', 'default', { timeout: 3_000 });
					await phone.context().close();
				}
			};
			const failures = await tvPerf(page, { seconds: 10, rate, state: 'T-01-join', testInfo, during: joins });
			expect(failures, failures.join('\n')).toEqual([]);
		} finally {
			await ctx.close();
		}
	});
