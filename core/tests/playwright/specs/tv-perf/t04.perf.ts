// ENC-TVS-604 (T-04-AT-10, TVS-38, DL-OWN-03): the base tier meets 04 §8 at both rates mid-song: `theo` on the built
// /tv, the stage's wipes, progress and line swaps running off the song clock for 30 s. Extras off.
import { test, expect } from '../../world/fixtures';
import { tvBudget, tvPerf, TV_RATES, TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';
import { resumeStageAudio, serveAudio, tone } from '../../world/audio';

// Slice 2 plays the song: the fixture's file is this tone, so the trace includes the real audio graph.
// The file's sample rate, not a CPU rate (those are TV_RATES).
const SAMPLE_HZ = 22050;
const WAV = tone({ seconds: 240, hz: [440], rate: SAMPLE_HZ });

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

for (const rate of TV_RATES)
	test(`T-04 mid-song at ${rate}× CPU for 30 s: 0 long tasks, 0 frames over 50 ms, 60 fps, budgets hold`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(120_000);
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
		try {
			const page = await ctx.newPage();
			await page.addInitScript(soundOn);
			await page.route('**/media/fixture/stage.wav', (r) => serveAudio(r, WAV));
			await page.goto('/tv?ui=next&at=theo');
			await expect(page.locator('[data-ui="enc-tv"][data-screen="T-04"] .ly[data-role="cur"]')).toBeVisible();
			await resumeStageAudio(page);
			await page.evaluate(() => document.fonts.ready);
			expect(await tvPerf(page, { seconds: 30, rate, state: 'T-04 theo', testInfo })).toEqual([]);
			expect(await tvBudget(page)).toEqual([]);
		} finally {
			await ctx.close();
		}
	});
