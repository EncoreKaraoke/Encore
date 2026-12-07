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

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

interface Load {
	parses: number;
	bigParse: number;
	measures: number;
	measuresLit: number;
	rafSites: Record<string, number>;
	ui: number[];
	/** `style` attribute writes on an element with a running animation (T-04-AT-10). */
	animStyle: number;
}

/** TVS-41's counters, before the page's own code: big `JSON.parse`s, `measureText` (and those while a wipe runs), and
 *  where every `requestAnimationFrame` comes from. */
function countLoad(big: number) {
	const L: Load = { parses: 0, bigParse: 0, measures: 0, measuresLit: 0, rafSites: {}, ui: [], animStyle: 0 };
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
		Object.assign(L, { parses: 0, bigParse: 0, measures: 0, measuresLit: 0, rafSites: {}, ui: [], animStyle: 0 });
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
		new MutationObserver((records) => {
			for (const r of records)
				if ((r.target as Element).getAnimations().some((a) => a.playState === 'running')) L.animStyle++;
		}).observe(document.querySelector('[data-ui="enc-tv"]')!, { subtree: true, attributeFilter: ['style'] });
	});

/** `ly:line` at every row swap of the lyric stack (a row in or out, or a row's role moving up), in the swap's task,
 *  and at every lit-row handover: a wipe made on a row, as a two-row line's second row takes over, or dropped, as a
 *  row's last word ends before the next line comes (#3560). */
const markLines = (page: Page) =>
	page.evaluate(() => {
		const stack = document.querySelector('[data-screen="T-04"] .lyrics')!;
		new MutationObserver((records) => {
			if (records.some((r) => r.type === 'childList' || r.attributeName === 'data-role')) performance.mark('ly:line');
		}).observe(stack, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-role'] });
		const animate = Element.prototype.animate;
		Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
			if (this.matches('.ly-wipe')) performance.mark('ly:line');
			return animate.apply(this, args);
		};
		const cancel = Animation.prototype.cancel;
		Animation.prototype.cancel = function (this: Animation) {
			const on = this.effect instanceof KeyframeEffect ? this.effect.target : null;
			if (on?.matches('.ly-wipe')) performance.mark('ly:line');
			return cancel.call(this);
		};
	});

/** #3603's mark: the top frames of a `forced reflow:` line that aren't in LyricStage's fit pass, the only code that
 *  hides and unhides rows (`data-fit` set to `hidden` or removed; BottomBand renders a `data-fit` of its own). A built
 *  page's names are minified, so the frame is matched by the source around it.
 *  shortcut: a 600-character window back from the frame; if a minifier moves the fit code apart, widen it. */
async function notFit(page: Page, line: string): Promise<string[]> {
	const out: string[] = [];
	const frames = [...line.matchAll(/(\S+):(\d+):(\d+)/g)];
	if (!frames.length) return [line];
	for (const [frame, url, ln, col] of frames) {
		const src = (await (await page.request.get(url!)).text()).split('\n')[Number(ln) - 1] ?? '';
		if (!FIT_HIDE.test(src.slice(Math.max(0, Number(col) - 600), Number(col) + 200))) out.push(frame);
	}
	if (line.includes('no stack')) out.push('no stack');
	return out;
}
const FIT_HIDE = /setAttribute\(\s*["'`]data-fit["'`]\s*,\s*["'`]hidden["'`]|removeAttribute\(\s*["'`]data-fit["'`]/;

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
			const f = await tvPerf(page, {
				seconds: 30,
				rate,
				state: 'T-04 theo + notice + wave',
				testInfo,
				forcedReflow: true
			});
			// Known red, #3603: the lyric fit pass forces a layout at each line build. Anything else fails now, a forced
			// reflow read anywhere but the fit code too; once #3603 is fixed this fails, to take the mark out.
			const reflow = f.filter((l) => l.startsWith('forced reflow:'));
			expect(f.filter((l) => !reflow.includes(l))).toEqual([]);
			expect(reflow.length, '#3603 fixed: take its known-red mark out of T-04-AT-10').toBe(1);
			expect(await notFit(page, reflow[0]!), 'a forced reflow outside the fit pass').toEqual([]);
			testInfo.annotations.push({ type: 'known red', description: `#3603: ${reflow[0]}` });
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
			expect(L.animStyle, '`style` writes on an animating element').toBe(0);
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
			expect(f).toEqual([]);
		} finally {
			await ctx.close();
		}
	});

// AT-19 at `/soon`: Next up's switch to "Get ready" paints nothing.
for (const rate of TV_RATES)
	test(`T-04-AT-19: theo at ${rate}× CPU, the switch to Get ready paints nothing`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(120_000);
		const { ctx, page } = await open(browser, world.baseURL, 'at=theo&reactions=0');
		try {
			await page.emulateMedia({ reducedMotion: 'no-preference' });
			// Built up front: in its `end` mode the pill is laid out but hidden until the last 20 s.
			const pill = page.locator(`${STAGE} footer .next`);
			await expect(pill).toHaveCount(1);
			// The fixture door sends the open TV the same moment's last 20 s, 2 s into the trace.
			const sent = (async () => {
				await page.waitForTimeout(2_000);
				await page.request.post('/api/dev/fixture', {
					data: { at: 'theo', state: 'T-04/soon', overrides: { reactions: '0' } }
				});
				await expect(pill).toHaveAttribute('data-soon', '');
			})();
			await tvDamage(page, { seconds: 6, rate, state: 'T-04 soon', testInfo });
			await sent;
			const names = await pill.evaluate((el) => {
				const name = (e: Element) =>
					`<${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className ? `.${e.className.split(' ')[0]}` : ''}>`;
				return [...new Set([el, ...el.querySelectorAll('*')].map(name))];
			});
			const damage = JSON.parse(
				testInfo.attachments.find((a) => a.name === `damage-T-04 soon-${rate}x.json`)!.body!.toString()
			) as { frame: number; layer: string }[];
			const frames = new Set(damage.filter((d) => names.includes(d.layer)).map((d) => d.frame));
			console.log(`T-04 soon at ${rate}×: Next up painted in ${frames.size} frames (${names.join(' ')})`);
			// Known red, #3604: the pill turns visible, which repaints it. Once it paints nothing this fails, to take the
			// mark out (the pass is `toBe(0)`).
			expect(frames.size, '#3604 fixed: take its known-red mark out of T-04-AT-19').toBeGreaterThan(0);
			testInfo.annotations.push({ type: 'known red', description: `#3604: ${frames.size} frames at ${rate}× CPU` });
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
