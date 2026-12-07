// T-06 §11.10 (TVS-38): 10 band cycles in 60 s over T-04 mid-song, at both CPU rates: 0 long tasks, 0 frames over
// 50 ms, median 60 fps, p5 55 fps, no layout in rAF. Each cycle is the Paused band (`T-04/paused`) for 3 s, then the
// song again for 3 s.
// shortcut: the `--band-h` once-per-band count (TVS-25b) is the band's own spec's when the scene's offset is a write.
import { test, expect } from '../../world/fixtures';
import { tvPerf, TV_RATES } from '../../world/tv';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

const CYCLES = 10;
const HALF_MS = 3_000;

for (const rate of TV_RATES)
	test(`T-06 ${CYCLES} band cycles over T-04 in 60 s at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
		test.setTimeout(180_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', state: 'T-04', motion: 'no-preference' });
		try {
			await expect(tv.root).toHaveAttribute('data-screen', 'T-04');
			const band = tv.page.locator('[role="status"][data-band="paused"]');
			let shown = 0;
			const cycles = async () => {
				for (let i = 0; i < CYCLES; i++) {
					await tv.load('theo', 'T-04/paused');
					await expect(band).toBeVisible();
					shown++;
					await tv.page.waitForTimeout(HALF_MS);
					await tv.load('theo', 'T-04');
					await expect(band).toHaveCount(0);
					await tv.page.waitForTimeout(HALF_MS);
				}
			};
			const [failures] = await Promise.all([
				tvPerf(tv.page, { seconds: (CYCLES * 2 * HALF_MS) / 1000, rate, state: 'T-06-cycles', testInfo }),
				cycles()
			]);
			expect(shown).toBe(CYCLES);
			expect(failures).toEqual([]);
		} finally {
			await tv.close();
		}
	});
