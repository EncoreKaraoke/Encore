// T-06 §11.10 (TVS-38): 10 band cycles in 60 s over T-04 mid-song, at both CPU rates: 0 long tasks, 0 frames over
// 50 ms, median 60 fps, p5 55 fps, no layout in rAF. Each cycle is the Paused band (`T-04/paused`) for 3 s, then the
// song again for 3 s. TVS-25b: the scene's offset is one write per band, its `data-band` set once as the band comes and
// cleared once as it goes, and never a `style` write on the scene.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { tvPerf, TV_RATES } from '../../world/tv';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const CYCLES = 10;
const HALF_MS = 3_000;

/** Every write to the scene root's `data-band` and `style` from now on, in `window.__sceneWrites`. */
const watchScene = (page: Page) =>
	page.evaluate(() => {
		const w = window as unknown as { __sceneWrites: { attr: string; value: string | null }[] };
		w.__sceneWrites = [];
		const scene = document.querySelector('[data-ui="enc-tv"]')!;
		new MutationObserver((records) => {
			// Each write's value before it: records come batched, so the attribute now may be a later write's.
			for (const r of records) w.__sceneWrites.push({ attr: r.attributeName!, value: r.oldValue });
		}).observe(scene, { attributes: true, attributeOldValue: true, attributeFilter: ['data-band', 'style'] });
	});
const sceneWrites = (page: Page) =>
	page.evaluate(() => (window as unknown as { __sceneWrites: { attr: string; value: string | null }[] }).__sceneWrites);

for (const rate of TV_RATES)
	test(`T-06 ${CYCLES} band cycles over T-04 in 60 s at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
		test.setTimeout(180_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', state: 'T-04', motion: 'no-preference' });
		try {
			await expect(tv.root).toHaveAttribute('data-screen', 'T-04');
			const band = tv.page.locator('[role="status"][data-band="paused"]');
			await watchScene(tv.page);
			let shown = 0;
			// On a fixed schedule from the start, so a slow load doesn't push the last cycles past the trace's end.
			const t0 = Date.now();
			const until = (ms: number) => tv.page.waitForTimeout(Math.max(0, t0 + ms - Date.now()));
			const cycles = async () => {
				for (let i = 0; i < CYCLES; i++) {
					await until(i * 2 * HALF_MS);
					await tv.load('theo', 'T-04/paused');
					await expect(band).toBeVisible();
					shown++;
					await until((i * 2 + 1) * HALF_MS);
					await tv.load('theo', 'T-04');
					await expect(band).toHaveCount(0);
				}
				expect(Date.now() - t0, 'the cycles ran inside the trace').toBeLessThan(CYCLES * 2 * HALF_MS);
			};
			const [failures] = await Promise.all([
				tvPerf(tv.page, { seconds: (CYCLES * 2 * HALF_MS) / 1000, rate, state: 'T-06-cycles', testInfo }),
				cycles()
			]);
			expect(shown).toBe(CYCLES);
			// Soft, so a red trace still reports the band writes after it.
			expect.soft(failures).toEqual([]);
			// One set (from none) and one clear (from paused) per band, in that order, and no style write.
			const writes = await sceneWrites(tv.page);
			expect(writes.filter((x) => x.attr === 'style')).toEqual([]);
			expect(writes.map((x) => x.value)).toEqual(Array.from({ length: CYCLES }, () => [null, 'paused']).flat());
		} finally {
			await tv.close();
		}
	});
