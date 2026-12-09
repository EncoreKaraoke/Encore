// T-05 §11.7 perf (TVS-38) on the room's real path through T-05: the lobby, a guest's pick of a song not made yet, and
// the next scene once it is ready. per-screen.perf.ts holds T-05 still on a fixture; this one runs a real room, so it
// also covers the lobby's power-down, T-05 mounting with its spinner, and both scene changes. Both CPU rates: 0 long
// tasks, 0 frames over 50 ms, median 60 fps, p5 55 fps, no layout in rAF. Then §11.7's long wait: 120 s on "getting
// ready" cost nothing, the JS heap flat (TVS-42) and no frame.ts callback registered.
import type { Browser, Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { lineOp } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { frameUsers, tvPerf, TV_DPR, TV_RATES, TV_VIEWPORT } from '../../world/tv';

/** The pick lands this far into the traced window, so the lobby before it is measured too. */
const PICK_AFTER_MS = 1_000;
/** Each of the stems job's two progress steps takes this long. A demo track is a file, so it has no fetch step, and it
 *  is ready once its vocals are out: T-05 is up for about 6 s. */
const STEMS_MS = 3_000;
const WAIT_MS = 120_000;
const MB = 1024 * 1024;
/** Flat, as T-12 and T-13 read TVS-42: the second reading within 2 MB of the first. */
const FLAT_BYTES = 2 * MB;

/** Ana in a room on manual phases, and the room's TV at 960x540 in the lobby. */
async function room(world: World, browser: Browser) {
	const ana = await world.openPhone('Ana');
	// Manual phases: on auto, the clock's tick can move the room to the wall clock's phase, and T-09, mid-trace.
	expect((await ana.request.put('/api/room/phase', { data: { mode: 'manual' } })).ok()).toBe(true);
	const songId = (await world.awaitDemoTrack('caroline')).id;
	const ctx = await browser.newContext({
		viewport: TV_VIEWPORT,
		deviceScaleFactor: TV_DPR,
		baseURL: world.baseURL,
		reducedMotion: 'no-preference'
	});
	// The room's screen: the making scene is the main TV's.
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
	await expect(page.locator('main.scene')).toHaveAttribute('data-screen', /^T-0[12]$/, { timeout: 20_000 });
	const pick = () => lineOp(ana, { op: 'line.add', turnId: crypto.randomUUID(), songId });
	return { page, pick, close: () => ctx.close() };
}

/** The JS heap in use after a full collection, bytes. */
async function heap(page: Page): Promise<number> {
	const cdp = await page.context().newCDPSession(page);
	try {
		await cdp.send('HeapProfiler.collectGarbage');
		return ((await cdp.send('Runtime.getHeapUsage')) as { usedSize: number }).usedSize;
	} finally {
		await cdp.detach();
	}
}

for (const rate of TV_RATES)
	test(`T-05 from the lobby on a guest's pick, and on once it is made, at ${rate}× CPU`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(120_000);
		const worker = await startFakeWorker(world, { slowMsFor: { stems: STEMS_MS } });
		const tv = await room(world, browser);
		try {
			// The pick, T-05 up with its stems step working, and T-05 gone once the song is ready (to the lobby with her turn
			// up next, or straight to her intro), all inside the window.
			const during = async () => {
				await tv.page.waitForTimeout(PICK_AFTER_MS);
				await tv.pick();
				const stems = tv.page.locator('main.scene[data-screen="T-05"] .step[data-job="stems"]');
				await expect(stems).toHaveAttribute('data-state', 'working', { timeout: 5_000 });
				await expect(tv.page.locator('main.scene')).toHaveAttribute('data-screen', /^T-0[23]$/, { timeout: 8_000 });
			};
			const failures = await tvPerf(tv.page, { seconds: 10, rate, state: 'T-05-from-lobby', testInfo, during });
			expect(failures, failures.join('\n')).toEqual([]);
		} finally {
			await tv.close();
			await worker.stop();
		}
	});

test('T-05 waiting 120 s on "getting ready": the heap flat, no frame.ts callback', async ({ world, browser }) => {
	test.setTimeout(WAIT_MS + 90_000);
	// The vocals step works for far longer than the wait; keepaliveMs holds the job's lease meanwhile.
	const worker = await startFakeWorker(world, { slowMsFor: { stems: 600_000 }, keepaliveMs: 2_000 });
	const tv = await room(world, browser);
	try {
		await tv.pick();
		const working = tv.page.locator('main.scene[data-screen="T-05"] .step[data-state="working"]');
		await expect(working).toBeVisible({ timeout: 10_000 });
		// Past the scene's flicker-on, so the first reading is T-05 at rest.
		await tv.page.waitForTimeout(2_000);
		const before = await heap(tv.page);
		const usersBefore = await frameUsers(tv.page);
		await tv.page.waitForTimeout(WAIT_MS);
		await expect(working, 'T-05 is still on "getting ready" after the wait').toBeVisible();
		const after = await heap(tv.page);
		const usersAfter = await frameUsers(tv.page);
		// -1: frame.ts never marked a count, so it has never had a callback.
		expect(
			[usersBefore, usersAfter].map((n) => Math.max(0, n)),
			'frame.ts callbacks before and after'
		).toEqual([0, 0]);
		expect(
			Math.abs(after - before),
			`heap ${(before / MB).toFixed(1)} MB, then ${(after / MB).toFixed(1)} MB after ${WAIT_MS / 1000} s`
		).toBeLessThan(FLAT_BYTES);
	} finally {
		await tv.close();
		await worker.stop();
	}
});
