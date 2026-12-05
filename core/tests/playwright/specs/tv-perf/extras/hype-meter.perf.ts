// ENC-TVX-105 (D-48, TV-67): base + `hype-meter` against its `TvExtraDef.budget` (maxLayers 1, maxAnimations 0,
// frameMsP95 16, heapMb 1), on T-04, the one screen in its 04 §8.1 Extras column, opened with `?extras=hype-meter` and
// a cheer wave (`reactions=30`) so the meter moves and the flare fires inside the trace. Both desktop perf passes.
import type { CDPSession, Page } from '@playwright/test';
import { test, expect } from '../../../world/fixtures';
import { tvBudget, tvPerf, TV_RATES, TV_VIEWPORT } from '../../../world/tv';
import { soundOn } from '../../../world/tv-room';
import { resumeStageAudio, serveAudio, tone } from '../../../world/audio';

const WAV = tone({ seconds: 240, hz: [440], rate: 22050 });
/** `TvExtraDef.budget` for `hype-meter` (server/tv-extras.ts), the numbers 04 §12.1 sets. */
const BUDGET = { maxLayers: 1, maxAnimations: 0, frameMsP95: 16, heapMb: 1 };
/** T-04's §12.1a row (its own perf spec's numbers). */
const T04 = { maxDom: 250, maxLayers: 4, maxAnimations: 4 };

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

/** The JS heap after a full collection, MB. */
async function heapMb(cdp: CDPSession): Promise<number> {
	await cdp.send('HeapProfiler.collectGarbage');
	const { usedSize } = (await cdp.send('Runtime.getHeapUsage')) as { usedSize: number };
	return usedSize / 1e6;
}

/** The fixture door again with this override set: the TV hears it as one snapshot. */
const load = (page: Page, overrides: Record<string, string>) =>
	page.request.post('/api/dev/fixture', { data: { at: 'theo', overrides } });

for (const rate of TV_RATES)
	test(`T-04 with hype-meter at ${rate}× CPU for 30 s: base + the extra's budget, its heap within 1 MB`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(150_000);
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
		try {
			const page = await ctx.newPage();
			await page.addInitScript(soundOn);
			await page.route('**/media/fixture/stage.wav', (r) => serveAudio(r, WAV));
			// Off first, so the heap the extra adds is measured on the same page.
			await page.goto('/tv?ui=next&at=theo&reactions=30&extras=none');
			const stage = page.locator('[data-ui="enc-tv"][data-screen="T-04"]');
			await expect(stage.locator('.lane')).toBeVisible();
			await resumeStageAudio(page);
			await page.evaluate(() => document.fonts.ready);
			const cdp = await ctx.newCDPSession(page);
			const base = await heapMb(cdp);
			expect((await load(page, { reactions: '30', extras: 'hype-meter' })).status()).toBe(200);
			await expect(stage.locator('.lane [data-hype="meter"]')).toBeVisible();
			await page.waitForTimeout(2_000);
			const added = (await heapMb(cdp)) - base;
			expect(added, `hype-meter adds ${added.toFixed(2)} MB of JS heap`).toBeLessThanOrEqual(BUDGET.heapMb);
			await cdp.detach();
			expect(
				await tvPerf(page, {
					seconds: 30,
					rate,
					state: 'T-04 theo + hype-meter',
					testInfo,
					frameMsP95: BUDGET.frameMsP95
				})
			).toEqual([]);
			expect(await tvBudget(page, { ...T04, extra: BUDGET })).toEqual([]);
		} finally {
			await ctx.close();
		}
	});
