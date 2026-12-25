// T-04 AT-21 (b) (04 TV-79, DL-BLD-181, DL-BLD-182, #5528): a line-timed line (no word times) on the stage, its
// Latin and CJK frames at 960 × 540, DPR 2. The engine's half (units, times, the width cap) is t04.test.ts.
import type { Browser, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { tvQuality, TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';
import { serveAudio, tone } from '../../world/audio';

const WAV = tone({ seconds: 240, hz: [440], rate: 22050 });

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const STAGE = 'main.scene[data-screen="T-04"]';
const cur = (page: Page) => page.locator(`${STAGE} .ly[data-role="cur"]:not(.instrumental)`);

async function open(browser: Browser, baseURL: string, state: string) {
	const ctx = await browser.newContext({ baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
	await ctx.addInitScript(soundOn);
	const page = await ctx.newPage();
	await watchQuality(page);
	await page.route('**/media/fixture/stage.wav', (r) => serveAudio(r, WAV));
	await page.goto(`/tv?ui=next&at=theo&state=${state}`);
	// From the frame the current line's wipe runs: the clock runs on from the load, so the rows are read and shot
	// first, near the fixture's moment (the engine re-places a paused wipe at its next check, so it can't be held).
	await page.waitForFunction(
		(sel) => {
			const ly = document.querySelector(`${sel} .ly[data-role="cur"]`);
			if (!ly || ly.querySelectorAll('.row').length !== 2) return false;
			// The sign face itself, not a fallback: a face only loads once text asks for it.
			const cs = getComputedStyle(ly);
			if (!document.fonts.check(`${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, ly.textContent ?? '')) return false;
			if (document.fonts.status !== 'loaded') return false;
			return document.getAnimations().some((a) => ((a.effect as KeyframeEffect).target as Element).matches('.ly-wipe'));
		},
		STAGE,
		{ polling: 'raf' }
	);
	return { ctx, page };
}

/** Each row of the current line: its words, and how far along it the sung copy reaches (0..1). */
const rowsOf = (page: Page) =>
	cur(page)
		.locator('.row')
		.evaluateAll((rows) =>
			rows.map((row) => {
				const r = row.getBoundingClientRect();
				const w = row.querySelector('.ly-wipe')!.getBoundingClientRect();
				return { text: row.querySelector('.ly-base')!.textContent, sung: (w.right - r.left) / r.width };
			})
		);

for (const [state, rows] of [
	['T-04/line-timed', ['We sang it loud under the', 'paper lanterns until dawn']],
	['T-04/line-timed-cjk', ['夜空に光る星たちと、', '今夜も一緒に歌おう']]
] as const)
	test(`T-04 AT-21 (b): ${state} shows two 48 px rows, the first part-sung, and fits`, async ({ browser, world }) => {
		const { ctx, page } = await open(browser, world.baseURL, state);
		try {
			const got = await rowsOf(page);
			// The frame AT-21 asks for in the run summary and the PR, at the moment the rows were read.
			const path = test.info().outputPath(`${state.replace('/', '-')}.png`);
			await page.screenshot({ path });
			await test.info().attach('frame', { path, contentType: 'image/png' });
			// The split is DL-BLD-182's (after "、" for the CJK line); no gap between CJK characters (TV-79).
			expect(got.map((r) => r.text)).toEqual([...rows]);
			// No step down to lyric-dim: both rows fit at the current line's 48 px (TV-08).
			expect(await cur(page).evaluate((el) => getComputedStyle(el).fontSize)).toBe('48px');
			// The sweep is on the first row, part-way: the clock is 40 % (Latin) or 30 % (CJK) through the line.
			expect(got[0]!.sung, 'the first row part-sung').toBeGreaterThan(0.05);
			expect(got[0]!.sung, 'the first row part-sung').toBeLessThan(0.98);
			expect(got[1]!.sung, 'the second row not yet sung').toBeLessThanOrEqual(0.01);
			// TVS-36's text fit (type floor, overflow, safe frame, overlap); TV-77's contrast is contrast.spec.ts's. The
			// song's own wipes and progress fill run the song's length, so the motion budgets don't apply (TVS-27).
			const fit = (await tvQuality(page)).filter((f) => !/^\[(reduced-motion|motion-budget)\]/.test(f));
			expect(fit).toEqual([]);
		} finally {
			await ctx.close();
		}
	});
