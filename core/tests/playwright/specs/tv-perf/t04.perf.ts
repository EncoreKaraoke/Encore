// ENC-TVS-604 (T-04-AT-10, AT-11; TVS-38, TVS-41; DL-OWN-03): the base tier mid-song at both rates, `theo` on the
// built /tv with a notice and a cheer wave, the stage's wipes, progress and line swaps running off the song clock for
// 30 s. Extras off. AT-19's damage trace waits on #3536.
import type { Browser, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { tvBudget, tvPerf, TV_RATES, TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';
import { resumeStageAudio, serveAudio, tone } from '../../world/audio';

// Slice 2 plays the song: the fixture's file is this tone, so the trace includes the real audio graph.
// The file's sample rate, not a CPU rate (those are TV_RATES).
const SAMPLE_HZ = 22050;
const WAV = tone({ seconds: 240, hz: [440], rate: SAMPLE_HZ });
const STAGE = '[data-ui="enc-tv"][data-screen="T-04"]';
/** TVS-41: a payload this long is a parse worth counting. */
const BIG_JSON = 8 * 1024;
/** One cheers delta a second from the fixture door, over 30 s, with slack for a throttled start. */
const MIN_PARSES = 20;

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

interface Load {
	parses: number;
	bigParse: number;
	measures: number;
	measuresLit: number;
	rafSites: Record<string, number>;
	ui: number[];
}

/** TVS-41's counters, before the page's own code: big `JSON.parse`s, `measureText` (and those while a wipe runs), and
 *  where every `requestAnimationFrame` comes from. */
function countLoad(big: number) {
	const L: Load = { parses: 0, bigParse: 0, measures: 0, measuresLit: 0, rafSites: {}, ui: [] };
	(window as unknown as { __load: Load }).__load = L;
	const parse = JSON.parse;
	JSON.parse = function (text: string, reviver?: Parameters<typeof parse>[1]) {
		L.parses++;
		if (typeof text === 'string' && text.length > big) L.bigParse++;
		return parse.call(this, text, reviver);
	};
	const lit = () =>
		[...document.querySelectorAll('.ly-wipe')].some((el) => el.getAnimations().some((a) => a.playState === 'running'));
	for (const proto of [CanvasRenderingContext2D.prototype, OffscreenCanvasRenderingContext2D.prototype]) {
		const measure = proto.measureText;
		proto.measureText = function (text: string) {
			L.measures++;
			if (lit()) L.measuresLit++;
			return measure.call(this, text);
		};
	}
	const raf = window.requestAnimationFrame.bind(window);
	window.requestAnimationFrame = (cb) => {
		// The caller's frame; a page script's is a URL, the harness's own taps are not.
		const site = (new Error().stack ?? '').split('\n')[2]?.trim() ?? '';
		if (/https?:\/\//.test(site)) L.rafSites[site] = (L.rafSites[site] ?? 0) + 1;
		return raf(cb);
	};
}

async function open(browser: Browser, baseURL: string, q: string) {
	const ctx = await browser.newContext({ baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
	const page = await ctx.newPage();
	await page.addInitScript(soundOn);
	await page.addInitScript(countLoad, BIG_JSON);
	await page.route('**/media/fixture/stage.wav', (r) => serveAudio(r, WAV));
	await page.goto(`/tv?ui=next&${q}`);
	await expect(page.locator(`${STAGE} .ly[data-role="cur"]`)).toBeVisible();
	await resumeStageAudio(page);
	await page.evaluate(() => document.fonts.ready);
	return { ctx, page };
}

/** From now: the counters start again, and every DOM change the room's feed makes (not the lyric stack's, nor the
 *  clock-driven time and beat boxes) is stamped. */
const startCounting = (page: Page) =>
	page.evaluate(() => {
		const L = (window as unknown as { __load: Load }).__load;
		Object.assign(L, { parses: 0, bigParse: 0, measures: 0, measuresLit: 0, rafSites: {}, ui: [] });
		const clock = '.lyrics, [data-damage-exempt="time"], [data-damage-exempt="beat"]';
		new MutationObserver((records) => {
			const from = (r: MutationRecord) => (r.target instanceof Element ? r.target : r.target.parentElement);
			if (records.some((r) => !from(r)?.closest(clock))) L.ui.push(performance.now());
		}).observe(document.querySelector('[data-ui="enc-tv"]')!, {
			subtree: true,
			childList: true,
			attributes: true,
			characterData: true
		});
	});

/** The most stamps inside any 1 s. */
const perSecond = (ts: number[]) => Math.max(0, ...ts.map((t) => ts.filter((u) => u >= t && u < t + 1000).length));

for (const rate of TV_RATES)
	test(`T-04-AT-10, AT-11: theo with a notice and a cheer wave at ${rate}× CPU for 30 s: 0 long tasks, 60 fps, budgets hold, no load on the main thread`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(120_000);
		// The host's lock notice, live for its 5 s from the load, and the door's 8 newest bursts every second.
		const { ctx, page } = await open(browser, world.baseURL, 'at=theo&state=T-04/notice&reactions=30');
		try {
			await expect(page.locator(`${STAGE} header .notice`)).toBeVisible();
			await startCounting(page);
			expect(await tvPerf(page, { seconds: 30, rate, state: 'T-04 theo + notice + wave', testInfo })).toEqual([]);
			const L = await page.evaluate(() => (window as unknown as { __load: Load }).__load);
			const lines = await page.evaluate(() => document.querySelectorAll('[data-screen="T-04"] p.ly').length);
			const ui = perSecond(L.ui);
			console.log(
				`T-04 load at ${rate}×: ${L.parses} parses (${L.bigParse} big), ${L.measures} measureText (${L.measuresLit} lit), ${L.ui.length} feed updates (${ui}/s at most), rAF from ${JSON.stringify(L.rafSites)}`
			);
			// The door's cheers delta comes every second, and the client parses each: the hook saw the feed.
			expect(L.parses, 'JSON.parse calls seen (the feed reached the page)').toBeGreaterThanOrEqual(MIN_PARSES);
			expect(L.bigParse, `JSON.parse of a payload over ${BIG_JSON} bytes`).toBe(0);
			// T-04 measures no text today (the lyric fit doesn't; only a chip's "+N more" label can): the bound is a
			// tripwire for a measure creeping into the line build or the lit row.
			expect(L.measuresLit, 'measureText while a row is lit').toBe(0);
			expect(L.measures).toBeLessThanOrEqual(8 + lines);
			expect(L.ui.length, 'the cheer wave reached the DOM').toBeGreaterThanOrEqual(1);
			expect(ui, 'feed-driven DOM updates in any second').toBeLessThanOrEqual(4);
			expect(Object.keys(L.rafSites), 'requestAnimationFrame is called from one place (frame.ts)').toHaveLength(1);
			expect(await tvBudget(page)).toEqual([]);
		} finally {
			await ctx.close();
		}
	});
