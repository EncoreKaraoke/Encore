// ENC-TVS-604 (T-04-AT-10, AT-11, AT-19; TVS-38, TVS-38a, TVS-41; DL-OWN-03): the base tier mid-song at both rates,
// `theo` on the built /tv, the stage's wipes, progress and line swaps running off the song clock for 30 s: with a
// notice and a cheer wave for the trace and the load, with no cheers for the damage. Extras off.
import type { Browser, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { tvBudget, tvDamage, tvPerf, TV_RATES, TV_VIEWPORT } from '../../world/tv';
import { openTvRoom, soundOn } from '../../world/tv-room';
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

/** #3560's causes, as tvDamage names them: a lyric row's nodes, the elapsed tick's, and the `html:has()` rules' chain.
 *  A per-frame animation tick shows up inside a counted recalc, so it is listed for the row and band animations. */
const CAUSES_3560 = [
	/^(SPAN class='(text|row|ly-base|ly-wipe|ly-fill)'|P class='ly')( (Invalidation set (matched class|invalidates self)|Related style rule|Style changed|Element has pending invalidation list|Added to layout|Removed from layout|Node was inserted into tree))?$/,
	/^SPAN class='elapsed' (Added to|Removed from) layout$/,
	/^#text (Added to layout|Removed from layout|Style changed|Text changed|Node was inserted into tree)$/,
	/^HTML( (Affected by :has\(\)|Element has pending invalidation list))?$/,
	/^(BODY|DIV id='svelte-announcer') (Invalidation set matched (tagName|id)|Related style rule)$/,
	/^(SPAN class='(beat|ly-wipe|ly-fill)'|DIV class='fill') Animation$/
];
/** T-04-AT-19's rows that #3560 causes: a lyric row or its fill painting between swaps, and a layout or a style recalc
 *  between them whose every cause is #3560's. */
const known3560 = (l: string) => {
	if (
		/^paint outside the exempt boxes between lines: (<span\.(row|ly-wipe|ly-fill)>|SPAN class='(row|ly-wipe|ly-fill) )/.test(
			l
		)
	)
		return true;
	const causes = /^(layout|style recalc) between lines: \d+ \(.*?; causes: (.+)\), [^,]+$/.exec(l)?.[2];
	return !!causes && causes.split(', ').every((c) => CAUSES_3560.some((r) => r.test(c.replace(/ ×\d+$/, ''))));
};
/** `ly:line` at every row swap of the lyric stack (a row in or out, or a row's role moving up), in the swap's task. */
const markLines = (page: Page) =>
	page.evaluate(() => {
		const stack = document.querySelector('[data-screen="T-04"] .lyrics')!;
		new MutationObserver((records) => {
			if (records.some((r) => r.type === 'childList' || r.attributeName === 'data-role')) performance.mark('ly:line');
		}).observe(stack, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-role'] });
	});

test("T-04-AT-19's #3560 mark: a layout or recalc is known only when every cause is #3560's", () => {
	const line = (what: string, causes: string) =>
		`${what} between lines: 3 (from the nearest line: 990 ms, 40 ms; causes: ${causes}), T-04 theo at 6× CPU`;
	const ours =
		"SPAN class='text' Related style rule ×86, #text Added to layout ×39, SPAN class='elapsed' Added to layout ×27";
	expect(known3560(line('layout', ours))).toBe(true);
	expect(known3560(line('style recalc', "HTML Affected by :has() ×34, HTML ×34, P class='ly' ×17"))).toBe(true);
	expect(known3560(line('layout', `${ours}, DIV class='chip' Style changed ×1`))).toBe(false);
	expect(known3560(line('style recalc', "SPAN class='hype' Animation ×2"))).toBe(false);
	expect(known3560(line('layout', 'none traced'))).toBe(false);
	expect(
		known3560('paint outside the exempt boxes between lines: <p.notice> 40 × 20 at 48,27, T-04 theo at 6× CPU')
	).toBe(false);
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

for (const rate of TV_RATES)
	test(`T-04-AT-19: theo at ${rate}× CPU for 30 s: between line swaps, paints only in the exempt boxes`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(120_000);
		const { ctx, page } = await open(browser, world.baseURL, 'at=theo&reactions=0');
		try {
			await markLines(page);
			const f = await tvDamage(page, { seconds: 30, rate, state: 'T-04 theo', testInfo });
			const marks = await page.evaluate(() => performance.getEntriesByName('ly:line').length);
			console.log(`T-04 damage at ${rate}×: ${marks} line marks; ${f.length ? f.join('\n') : 'clean'}`);
			// theo swaps a line every few seconds: the marks saw the stack.
			expect(marks, 'ly:line marks over the 30 s').toBeGreaterThanOrEqual(3);
			// Known red, #3560: the rows and their fills paint, and the stack and the elapsed tick restyle, between swaps.
			// Anything else fails now; once #3560's rows are gone this fails too, to take the mark out.
			const known = f.filter(known3560);
			expect(f.filter((l) => !known3560(l))).toEqual([]);
			expect(known.length, '#3560 fixed: take its known-red mark out of T-04-AT-19').toBeGreaterThan(0);
			testInfo.annotations.push({ type: 'known red', description: `#3560: ${known.length} rows at ${rate}× CPU` });
		} finally {
			await ctx.close();
		}
	});

// AT-19's second run: one top-mode notice in and out paints the TopBand at most once each way.
for (const rate of TV_RATES)
	test(`T-04-AT-19: theo at ${rate}× CPU, a notice in and out: at most one TopBand paint each way`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(120_000);
		const tv = await openTvRoom(browser, world.baseURL, {
			at: 'theo',
			overrides: { reactions: '0' },
			motion: 'no-preference'
		});
		try {
			await expect(tv.page.locator(`${STAGE} .ly[data-role="cur"]`)).toBeVisible();
			const top = `${STAGE} header.band`;
			const notice = tv.page.locator(`${top} .notice`);
			// The host's lock notice, live for its 5 s from the load: it enters 2 s into the trace and leaves at 7.
			const sent = (async () => {
				await tv.page.waitForTimeout(2_000);
				await tv.load('theo', 'T-04/notice', { reactions: '0' });
				await expect(notice).toBeVisible();
				await expect(notice).toHaveCount(0, { timeout: 8_000 });
			})();
			await tvDamage(tv.page, { seconds: 10, rate, state: 'T-04 notice', testInfo });
			await sent;
			const names = await tv.page.evaluate((sel) => {
				const band = document.querySelector(sel)!;
				const name = (el: Element) =>
					`<${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? `.${el.className.split(' ')[0]}` : ''}>`;
				return [...new Set([band, ...band.querySelectorAll('*')].map(name)), '<p.notice>'];
			}, top);
			const damage = JSON.parse(
				testInfo.attachments.find((a) => a.name === `damage-T-04 notice-${rate}x.json`)!.body!.toString()
			) as { frame: number; layer: string }[];
			// One paint of the band (or anything in it) per frame it changes in: frames, not paint events.
			const frames = new Set(damage.filter((d) => names.includes(d.layer)).map((d) => d.frame));
			console.log(`T-04 notice at ${rate}×: TopBand painted in ${frames.size} frames`);
			expect(frames.size, 'the trace saw the notice paint').toBeGreaterThanOrEqual(1);
			expect(frames.size, 'frames the TopBand painted in, over a notice in and out').toBeLessThanOrEqual(2);
		} finally {
			await tv.close();
		}
	});
