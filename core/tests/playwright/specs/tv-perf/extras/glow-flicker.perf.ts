// ENC-TVX-102 (D-48, TV-67): base + `glow-flicker` against its `TvExtraDef.budget` (maxLayers 2, maxAnimations 2,
// frameMsP95 16, heapMb 1) on each screen in its 04 §8.1 Extras column: T-01 (the Joined plate and chip), T-02 (the
// newcomer chip), T-03 (the singer dot ring), T-10 and T-11 (the halo), and T-04 (below). T-01's and T-02's moment comes inside a 10 s
// trace; T-03, T-10 and T-11 flicker as they arrive, so their trace starts 300 ms into the flicker. Both desktop perf passes.
import type { CDPSession } from '@playwright/test';
import { test, expect } from '../../../world/fixtures';
import { tvBudget, tvPerf, TV_RATES, TV_VIEWPORT } from '../../../world/tv';
import { openTvRoom, soundOn } from '../../../world/tv-room';
import { resumeStageAudio, serveAudio, tone } from '../../../world/audio';
import { screenBudget } from '../../../world/tv-budgets';
import { extraLeg, guardOffs, heapOver } from '../../../world/tv-extra-leg';
import { recordSent } from '../../../world/tv-extra-off';
import { TV_EXTRA_DEFS } from '$lib/server/tv-extras';

/** `TvExtraDef.budget` for `glow-flicker`: the catalogue's own numbers (04 §12.1). */
const BUDGET = TV_EXTRA_DEFS.find((d) => d.key === 'glow-flicker')!.budget;
const ON = { extras: 'glow-flicker' };

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

/** Each screen: where the TV opens, and the load that brings its flickering moment (`people` 7 then 8: one newcomer;
 *  a jump of five at once, crowd3 to crowd8, costs T-02's own render about 50 ms at 6×, flicker or not). */
const SCREENS = [
	{
		id: 'T-01',
		on: 'main.scene[data-screen="T-01"]',
		from: ['doors', undefined, {}],
		to: ['doors', 'T-01/joined', {}],
		arrives: false
	},
	{
		id: 'T-02',
		on: 'main.scene[data-screen="T-02"]',
		from: ['theo', 'T-02/open', { people: '7' }],
		to: ['theo', 'T-02/open', { people: '8' }],
		arrives: false
	},
	{
		id: 'T-03',
		on: 'main.scene[data-screen="T-03"]',
		from: ['arrive', 'T-02/open', {}],
		to: ['crowd3', 'T-03', {}],
		arrives: true
	},
	{
		id: 'T-10',
		on: 'main.scene[data-screen="T-10"]',
		from: ['arrive', 'T-02/open', {}],
		to: ['arrive', 'T-10', {}],
		arrives: true
	},
	{
		id: 'T-11',
		on: 'main.scene[data-screen="T-11"]',
		from: ['arrive', 'T-02/open', {}],
		to: ['doors', 'T-11', {}],
		arrives: true
	}
] as const;

/** The JS heap after a full collection, MB. */
async function heapMb(cdp: CDPSession): Promise<number> {
	await cdp.send('HeapProfiler.collectGarbage');
	const { usedSize } = (await cdp.send('Runtime.getHeapUsage')) as { usedSize: number };
	return usedSize / 1e6;
}

for (const rate of TV_RATES)
	for (const s of SCREENS)
		test(`${s.id} with glow-flicker at ${rate}× CPU, through its flicker: base + the extra's budget`, async ({
			world,
			browser
		}, testInfo) => {
			test.setTimeout(120_000);
			const tv = await openTvRoom(browser, world.baseURL, {
				at: s.from[0],
				state: s.from[1],
				overrides: { ...ON, ...s.from[2] },
				motion: 'no-preference',
				init: recordSent
			});
			try {
				await tv.page.evaluate(() => document.fonts.ready);
				// The heap around a first flicker (T-01 only); the flicker's code is already in, warmed as the screen mounted.
				let cdp: CDPSession | null = null;
				let base = 0;
				if (s.id === 'T-01') {
					cdp = await tv.ctx.newCDPSession(tv.page);
					base = await heapMb(cdp);
				}
				// T-03's base also stalls 8-10 s after it arrives (#3067), well past the flicker: 6 s there.
				const state = `${s.id} + glow-flicker`;
				const seconds = s.id === 'T-03' ? 6 : 10;
				const trace = () => tvPerf(tv.page, { seconds, rate, state, testInfo, frameMsP95: BUDGET.frameMsP95 });
				const found: string[] = [];
				if (s.arrives) {
					// The flicker plays as the screen arrives, whose own cost is base (#3067): trace from 300 ms into it.
					await tv.load(s.to[0], s.to[1], { ...ON, ...s.to[2] });
					await expect(tv.page.locator(s.on)).toBeVisible();
					await tv.page.waitForFunction(() =>
						document.getAnimations().some((a) => Number(a.effect?.getComputedTiming().duration) === 1200)
					);
					await tv.page.waitForTimeout(300);
					found.push(...(await trace()));
				} else {
					const traced = trace();
					await tv.page.waitForTimeout(1_500);
					await tv.load(s.to[0], s.to[1], { ...ON, ...s.to[2] });
					await expect(tv.page.locator(s.on)).toBeVisible();
					found.push(...(await traced));
				}
				let heapAddedMb: number | undefined;
				if (cdp) {
					heapAddedMb = (await heapMb(cdp)) - base;
					found.push(...heapOver('glow-flicker', heapAddedMb, BUDGET.heapMb));
					await cdp.detach();
				}
				// T-02 is at its 4 already: the flicker takes the flourish slot there, so no allowance is added (TVS-28c).
				const extra = s.id === 'T-02' ? { maxLayers: 0, maxAnimations: 0 } : BUDGET;
				found.push(...(await guardOffs(tv.page)));
				found.push(...(await tvBudget(tv.page, { ...screenBudget(s.id), extra })));
				extraLeg(testInfo, { extra: 'glow-flicker', state, rate, heapAddedMb }, found);
			} finally {
				await tv.close();
			}
		});

// T-04's flicker (§12.1a, #3073) is the top band's lit ring, once as the stage mounts, in the flourish slot: T-04 is at
// its 4 already (TVS-28c), so the extra adds nothing there and the trace holds T-04's base row with no allowance. The
// ring flickers before the stage's audio is resumed, so the 10 s here is the song after it; the layers while it runs
// are glow-flicker.spec.ts's.
const WAV = tone({ seconds: 60, hz: [440], rate: 22050 });

for (const rate of TV_RATES)
	test(`T-04 with glow-flicker at ${rate}× CPU for 10 s: T-04's base row, nothing added`, async ({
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
			await page.goto('/tv?ui=next&at=theo&extras=glow-flicker');
			await expect(page.locator('main.scene[data-screen="T-04"] .lane')).toBeVisible();
			await resumeStageAudio(page);
			await page.evaluate(() => document.fonts.ready);
			const state = 'T-04 theo + glow-flicker';
			const found = await tvPerf(page, { seconds: 10, rate, state, testInfo, frameMsP95: BUDGET.frameMsP95 });
			found.push(...(await guardOffs(page)));
			found.push(...(await tvBudget(page, { ...screenBudget('T-04'), extra: { maxLayers: 0, maxAnimations: 0 } })));
			extraLeg(testInfo, { extra: 'glow-flicker', state, rate }, found);
		} finally {
			await ctx.close();
		}
	});
