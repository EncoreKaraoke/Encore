// ENC-TVX-101 (D-48, TV-67): base + `beat-visualizer` against its `TvExtraDef.budget` (maxLayers 1, maxAnimations 0,
// frameMsP95 16, heapMb 6; +1 frame user), opened with `?extras=beat-visualizer`, on every screen in its 04 §8.1
// Extras column: T-04, and T-14 (a words-only copy, which never draws it, so it runs at base with the extra on).
// Both desktop perf passes. Behind the lyrics is Visualizer (`behind=viz`), so T-04's band is the live canvas.
import type { CDPSession, Page } from '@playwright/test';
import { test, expect } from '../../../world/fixtures';
import { tvBudget, tvPerf, TV_RATES, TV_VIEWPORT } from '../../../world/tv';
import { soundOn } from '../../../world/tv-room';
import { resumeStageAudio, serveAudio, tone } from '../../../world/audio';
import { screenBudget } from '../../../world/tv-budgets';
import { extraLeg, guardOffs, heapOver } from '../../../world/tv-extra-leg';
import { recordSent } from '../../../world/tv-extra-off';
import { TV_EXTRA_DEFS } from '$lib/server/tv-extras';

const WAV = tone({ seconds: 240, hz: [440], rate: 22050 });
/** `TvExtraDef.budget` for `beat-visualizer`: the catalogue's own numbers (04 §12.1). */
const BUDGET = TV_EXTRA_DEFS.find((d) => d.key === 'beat-visualizer')!.budget;
/** T-04's §8.1 row, from tv-budgets.json. */
const T04 = screenBudget('T-04');

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

/** The JS heap after a full collection, MB. */
async function heapMb(cdp: CDPSession): Promise<number> {
	await cdp.send('HeapProfiler.collectGarbage');
	const { usedSize } = (await cdp.send('Runtime.getHeapUsage')) as { usedSize: number };
	return usedSize / 1e6;
}

/** The fixture door again, as `/tv?at=` loaded it, with this extras map: the TV hears it as one `tv.extras` delta. */
const load = (page: Page, overrides: Record<string, string>) =>
	page.request.post('/api/dev/fixture', { data: { at: 'theo', overrides } });

for (const rate of TV_RATES)
	test(`T-04 with beat-visualizer at ${rate}× CPU for 30 s: base + the extra's budget, its heap within it`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(150_000);
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
		try {
			const page = await ctx.newPage();
			await page.addInitScript(soundOn);
			await page.addInitScript(recordSent);
			await page.route('**/media/fixture/stage.wav', (r) => serveAudio(r, WAV));
			// Off first, so the heap the extra adds is measured on the same page.
			await page.goto('/tv?ui=next&at=theo&behind=viz&extras=none');
			const stage = page.locator('main.scene[data-screen="T-04"]');
			await expect(stage.locator('[data-viz="still"]')).toBeVisible();
			await resumeStageAudio(page);
			await page.evaluate(() => document.fonts.ready);
			const cdp = await ctx.newCDPSession(page);
			const base = await heapMb(cdp);
			expect((await load(page, { behind: 'viz', extras: 'beat-visualizer' })).status()).toBe(200);
			await expect(stage.locator('canvas[data-viz="live"]')).toBeVisible();
			// Inside the frame guard's 2 s settle after the load: the forced collection is the harness's own long frame (#4315).
			await page.waitForTimeout(1_000);
			const added = (await heapMb(cdp)) - base;
			await cdp.detach();
			const state = 'T-04 theo + beat-visualizer';
			const found = heapOver('beat-visualizer', added, BUDGET.heapMb);
			found.push(...(await tvPerf(page, { seconds: 30, rate, state, testInfo, frameMsP95: BUDGET.frameMsP95 })));
			found.push(...(await guardOffs(page)));
			found.push(...(await tvBudget(page, { ...T04, extra: BUDGET })));
			extraLeg(testInfo, { extra: 'beat-visualizer', state, rate, heapAddedMb: added }, found);
		} finally {
			await ctx.close();
		}
	});

for (const rate of TV_RATES)
	test(`T-14 with beat-visualizer at ${rate}× CPU for 30 s: no visualizer on the copy, base budgets hold`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(120_000);
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
		try {
			const page = await ctx.newPage();
			await page.addInitScript(soundOn);
			await page.addInitScript(recordSent);
			await page.route('**/media/fixture/stage.wav', (r) => serveAudio(r, WAV));
			await page.goto('/tv?ui=next&at=theo&role=words&behind=viz&extras=beat-visualizer');
			const words = page.locator('main.scene[data-screen="T-14"]');
			await expect(words.locator('.ly[data-role="cur"]')).toBeVisible();
			await expect(words.locator('[data-viz]')).toHaveCount(0);
			await page.evaluate(() => document.fonts.ready);
			const state = 'T-14 theo + beat-visualizer';
			const found = await tvPerf(page, { seconds: 30, rate, state, testInfo, frameMsP95: BUDGET.frameMsP95 });
			found.push(...(await guardOffs(page)));
			found.push(...(await tvBudget(page)));
			extraLeg(testInfo, { extra: 'beat-visualizer', state, rate }, found);
		} finally {
			await ctx.close();
		}
	});
