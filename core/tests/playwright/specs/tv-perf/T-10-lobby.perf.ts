// T-10 §11 perf (TVS-38) on the room's real path into T-10: the lobby, then the host shows a crate on every phone
// (H-10). T-10.perf.ts traces the screen on fixtures; this one runs a real room with three ready songs, so it also
// covers the lobby's power-down, T-10 mounting and its plate's hum starting. Both CPU rates: 0 long tasks, 0 frames
// over 50 ms, median 60 fps, p5 55 fps, no layout in rAF.
import { test, expect } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { tvPerf, TV_DPR, TV_RATES, TV_VIEWPORT } from '../../world/tv';

/** The host's feature lands this far into the traced window, so the lobby before it is measured too. */
const FEATURE_AFTER_MS = 2_500;
const SONGS = ['caroline', 'prayer', 'bohemian'];

for (const rate of TV_RATES)
	test(`T-10 from the lobby on a host's featured crate at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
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
			for (const q of SONGS) await readySong(world, host, q);
			const made = await host.request.post('/api/room/crates', { data: { name: 'Belters' } });
			expect(made.ok(), `POST /api/room/crates: ${made.status()}`).toBe(true);
			const crateId = ((await made.json()) as { data: { id: string } }).data.id;
			const songIds = await Promise.all(SONGS.map(async (q) => (await world.awaitDemoTrack(q)).id));
			const items = await host.request.put(`/api/room/crates/${crateId}/items`, { data: { op: 'add-many', songIds } });
			expect(items.ok(), `PUT crate items: ${items.status()}`).toBe(true);

			// The room's screen: the featured scene is the main TV's.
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
			const feature = async () => {
				await page.waitForTimeout(FEATURE_AFTER_MS);
				const res = await host.request.put('/api/room/featured-crate', { data: { crateId } });
				expect(res.ok(), `PUT /api/room/featured-crate: ${res.status()}`).toBe(true);
			};
			const failures = await tvPerf(page, { seconds: 6, rate, state: 'T-10-from-lobby', testInfo, during: feature });
			await expect(page.locator('main.scene[data-screen="T-10"]')).toBeVisible();
			expect(failures, failures.join('\n')).toEqual([]);
		} finally {
			await ctx.close();
			await worker.stop();
		}
	});
