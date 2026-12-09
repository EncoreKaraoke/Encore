// ENC-TVX-104 (D-48, TV-52, TV-67): base + `phase-crossfade` against its `TvExtraDef.budget` (maxLayers 1,
// maxAnimations 1, frameMsP95 16, heapMb 8), on T-09, the one screen in its 04 §8.1 Extras column, opened with
// `?extras=phase-crossfade`. The night changes phase inside the trace, so the whole 8 s fade is traced. Both desktop
// perf passes.
import type { CDPSession, Page } from '@playwright/test';
import { test, expect } from '../../../world/fixtures';
import { tvBudget, tvPerf, TV_RATES, TV_VIEWPORT } from '../../../world/tv';
import { soundOn } from '../../../world/tv-room';
import { screenBudget } from '../../../world/tv-budgets';
import { extraLeg, guardOffs, heapOver } from '../../../world/tv-extra-leg';
import { recordSent, sentOf } from '../../../world/tv-extra-off';
import { TV_EXTRA_DEFS } from '$lib/server/tv-extras';

/** `TvExtraDef.budget` for `phase-crossfade`: the catalogue's own numbers (04 §12.1). */
const BUDGET = TV_EXTRA_DEFS.find((d) => d.key === 'phase-crossfade')!.budget;
/** T-09's §8.1 row, from tv-budgets.json. */
const T09 = screenBudget('T-09');

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

/** The JS heap after a full collection, MB. */
async function heapMb(cdp: CDPSession): Promise<number> {
	await cdp.send('HeapProfiler.collectGarbage');
	const { usedSize } = (await cdp.send('Runtime.getHeapUsage')) as { usedSize: number };
	return usedSize / 1e6;
}

/** The fixture door again: the TV hears it as one snapshot. */
const load = (page: Page, state: string, extras: string) =>
	page.request.post('/api/dev/fixture', { data: { at: 'doors', state, overrides: { extras } } });

for (const rate of TV_RATES)
	test(`T-09 with phase-crossfade at ${rate}× CPU for 12 s, through an 8 s phase change: base + the extra's budget`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(150_000);
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
		try {
			const page = await ctx.newPage();
			await page.addInitScript(soundOn);
			await page.addInitScript(recordSent);
			// Off first, so the heap the extra adds is measured on the same page.
			await page.goto('/tv?ui=next&at=doors&state=T-09/warmup&extras=none');
			const phase = page.locator('main.scene[data-screen="T-09"] .phase');
			await expect(phase).toHaveAttribute('data-phase-card', 'warmup');
			await page.evaluate(() => document.fonts.ready);
			const cdp = await ctx.newCDPSession(page);
			const base = await heapMb(cdp);
			expect((await load(page, 'T-09/warmup', 'phase-crossfade')).status()).toBe(200);
			await expect(page.locator('.backdrop[data-phase-layer]')).toHaveCount(1);
			// The forced collection is a long frame of the harness's own, so it runs inside the frame guard's 2 s settle
			// after the load (SETTLE_MS): later, the guard took it for the extra's and turned the extra off (#4315).
			await page.waitForTimeout(1_000);
			const added = (await heapMb(cdp)) - base;
			await cdp.detach();
			const state = 'T-09 warmup → peak + phase-crossfade';
			const found = heapOver('phase-crossfade', added, BUDGET.heapMb);
			// The night moves on 1.5 s into the trace, so the whole 8 s fade runs inside its 12 s. (Not 30 s: T-09 gives
			// way to the next scene about 28 s after a change, and that scene's mount is not this extra's cost; T-09's own
			// trace, T-09.perf.ts, is 10 s.)
			const traced = tvPerf(page, { seconds: 12, rate, state, testInfo, frameMsP95: BUDGET.frameMsP95 });
			await page.waitForTimeout(1_500);
			expect((await load(page, 'T-09/peak', 'phase-crossfade')).status()).toBe(200);
			found.push(...(await traced));
			// And the budgets sampled while a fade runs (the next change, peak → late).
			expect((await load(page, 'T-09/late', 'phase-crossfade')).status()).toBe(200);
			// Two phase layers while it fades, unless the frame guard turned the extra off (a slow frame at 6×), which is
			// recorded as its own line. Read before tvBudget: its layer-tree sampling is a long frame of the harness's own.
			const fading = async () => (await page.locator('[data-phase-layer]').count()) === 2;
			await expect.poll(async () => (await fading()) || (await sentOf(page)).length > 0).toBe(true);
			found.push(...(await guardOffs(page)));
			found.push(...(await tvBudget(page, { ...T09, extra: BUDGET, sampleMs: 3_000 })));
			extraLeg(testInfo, { extra: 'phase-crossfade', state, rate, heapAddedMb: added }, found);
		} finally {
			await ctx.close();
		}
	});
