// ENC-TVX-103 (D-48, TV-67): base + `dense-cheers` against its `TvExtraDef.budget` (maxLayers 1, maxAnimations 2,
// frameMsP95 16, heapMb 2), on T-04, the one screen in its 04 §8.1 Extras column, opened with `?extras=dense-cheers`
// and a cheer wave (`reactions=30`) so the fountain flies two groups inside the trace. Both desktop perf passes.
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
/** `TvExtraDef.budget` for `dense-cheers`: the catalogue's own numbers (04 §12.1). */
const BUDGET = TV_EXTRA_DEFS.find((d) => d.key === 'dense-cheers')!.budget;
/** T-04's §8.1 row, from tv-budgets.json. */
const T04 = screenBudget('T-04');

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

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
	test(`T-04 with dense-cheers at ${rate}× CPU for 30 s: base + the extra's budget, its heap within it`, async ({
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
			await page.goto('/tv?ui=next&at=theo&reactions=30&extras=none');
			const stage = page.locator('main.scene[data-screen="T-04"]');
			await expect(stage.locator('.lane')).toBeVisible();
			await resumeStageAudio(page);
			await page.evaluate(() => document.fonts.ready);
			const cdp = await ctx.newCDPSession(page);
			const base = await heapMb(cdp);
			expect((await load(page, { reactions: '30', extras: 'dense-cheers' })).status()).toBe(200);
			await expect(stage.locator('.lane [data-fountain="group"]').first()).toBeVisible({ timeout: 8_000 });
			// Inside the frame guard's 2 s settle after the load: the forced collection is the harness's own long frame (#4315).
			await page.waitForTimeout(1_000);
			const added = (await heapMb(cdp)) - base;
			await cdp.detach();
			const state = 'T-04 theo + dense-cheers';
			const found = heapOver('dense-cheers', added, BUDGET.heapMb);
			found.push(...(await tvPerf(page, { seconds: 30, rate, state, testInfo, frameMsP95: BUDGET.frameMsP95 })));
			found.push(...(await guardOffs(page)));
			found.push(...(await tvBudget(page, { ...T04, extra: BUDGET, sampleMs: 3_000 })));
			extraLeg(testInfo, { extra: 'dense-cheers', state, rate, heapAddedMb: added }, found);
		} finally {
			await ctx.close();
		}
	});
