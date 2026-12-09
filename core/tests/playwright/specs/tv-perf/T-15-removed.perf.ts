// T-15 §11 perf (TVS-38) on the room's real path: a copy screen beside the room's TV, taken out by the host from
// Room › Screens, then let back in. T-15.perf.ts holds T-15 on a fixture; this one runs a real room, so it also
// covers the copy's scene going, T-15 coming in and resting, and the copy leaving T-15 by itself. Both CPU rates:
// 0 long tasks, 0 frames over 50 ms, median 60 fps, p5 55 fps, no layout in rAF.
import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { screenAct, screenRows } from '../../world/screens';
import { tvPerf, TV_DPR, TV_RATES, TV_VIEWPORT } from '../../world/tv';

/** A TV on the room's page, online, past T-07 when headless Chromium leaves the sound context suspended. */
async function openScreen(ctx: BrowserContext, code: string): Promise<Page> {
	const page = await ctx.newPage();
	await page.goto(`/tv?ui=next&room=${encodeURIComponent(code)}`);
	await expect(page.locator('main.scene')).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
	const t07 = page.locator('[data-screen="T-07"] button');
	if (
		await t07.waitFor({ timeout: 1_500 }).then(
			() => true,
			() => false
		)
	)
		await t07.click();
	return page;
}

/** Into the traced window: the take-out. The screen is told once the 10 s Undo window and its 2 s grace have passed
 *  (`SHUT_OUT_AFTER_MS`, ws/tv.ts), so T-15 comes in about 12 s later. It rests, then the host lets it back in, and
 *  the copy leaves T-15 within 1 s on the socket it has, with no reload (T-15 §1, #4394). */
const REMOVE_AT_MS = 500;
const SHUT_OUT_MS = 12_000;
const REST_MS = 1_000;
const LET_BACK_IN_MS = 1_000;

for (const rate of TV_RATES)
	test(`T-15 as the host takes a copy screen out and lets it back in at ${rate}× CPU`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(180_000);
		const tvOpts = { viewport: TV_VIEWPORT, deviceScaleFactor: TV_DPR, baseURL: world.baseURL };
		const seat = await browser.newContext(tvOpts);
		const ctx = await browser.newContext({ ...tvOpts, reducedMotion: 'no-preference' });
		try {
			const host = await world.openPhone('Alex');
			await world.becomeHost(host);
			// The room's own TV, so the traced screen is a copy: the main TV can't be taken out (D-28).
			await seat.addCookies([world.tvCookie]);
			await openScreen(seat, world.code);
			const before = new Set((await screenRows(host)).map((r) => r.id));
			const page = await openScreen(ctx, world.code);
			await expect
				.poll(async () => (await screenRows(host)).filter((r) => !r.isTv && !before.has(r.id)).length)
				.toBe(1);
			const copyId = (await screenRows(host)).find((r) => !r.isTv && !before.has(r.id))!.id;
			await expect(page.locator('main.scene')).not.toHaveAttribute('data-screen', 'T-15');
			const takeOut = async () => {
				await page.waitForTimeout(REMOVE_AT_MS);
				expect((await screenAct(host, 'remove', copyId)).ok(), 'remove').toBe(true);
				await expect(page.locator('main.scene[data-screen="T-15"] [data-shut-out="removed"]')).toBeVisible({
					timeout: SHUT_OUT_MS + 3_000
				});
				await page.waitForTimeout(REST_MS);
				expect((await screenAct(host, 'restore', copyId)).ok(), 'restore').toBe(true);
				await expect(page.locator('main.scene'), 'let back in within 1 s').not.toHaveAttribute('data-screen', 'T-15', {
					timeout: LET_BACK_IN_MS
				});
			};
			const failures = await tvPerf(page, { seconds: 18, rate, state: 'T-15-removed', testInfo, during: takeOut });
			expect(failures, failures.join('\n')).toEqual([]);
		} finally {
			await ctx.close();
			await seat.close();
		}
	});
