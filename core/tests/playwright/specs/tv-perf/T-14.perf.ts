// T-14 §11 (TVS-38): the words copy over 30 s mid-song at `theo`, at both CPU rates: 0 long tasks, 0 frames over 50 ms,
// median 60 fps, p5 55 fps, no layout in rAF while the lit row wipes, and 0 `style` writes on a wiping row's wipe.
// TVS-41 over the same run: no `JSON.parse` over 8 KB. TVS-42: three songs back to back (theo, duet, jo), the heap
// under 40 MB at each, song 3 within 2 MB of song 1, and no more lyric rows or running animations after song 3 than 1.
// shortcut: TVS-41's drift-check DOM writes and measureText-while-lit counts, and TVS-42's page memory (< 200 MB), wait
// for the heap harness (ENC-TVP), which can tell a callback's writes and a lit row's measures apart.
import type { CDPSession, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { tvPerf, TV_RATES } from '../../world/tv';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const WORDS = { role: 'words' };
const MB = 1024 * 1024;

type Counts = { parses: string[]; wipeStyle: number; epoch?: string; foreign: boolean; resyncs: number };

/** Before the page's own code: count every `JSON.parse` over 8 KB, and each snapshot that answers a delta of another
 *  epoch (a resync), in `window.__t14`. A resync's own snapshot is the fixture door's (D-32, #3550), so not counted. */
function countParses() {
	const c: Counts = { parses: [], wipeStyle: 0, foreign: false, resyncs: 0 };
	(window as unknown as { __t14: Counts }).__t14 = c;
	const parse = JSON.parse;
	JSON.parse = function (text: string, reviver?: Parameters<typeof JSON.parse>[1]) {
		const large = typeof text === 'string' && text.length > 8 * 1024;
		if (large) c.parses.push(`${text.length} B: ${text.slice(0, 60)}`);
		const v = parse(text, reviver) as { t?: string; epoch?: string } | null;
		if (v?.t === 'snapshot') {
			if (c.foreign) {
				c.resyncs++;
				if (large) c.parses.pop();
			}
			Object.assign(c, { foreign: false, epoch: v.epoch });
		} else if (v?.t === 'delta' && c.epoch && v.epoch !== c.epoch) c.foreign = true;
		return v;
	};
}

/** From now on: each `style` write on a row's wipe (`.ly-wipe`, `.ly-fill`). */
const watchWipes = (page: Page) =>
	page.evaluate(() => {
		const c = (window as unknown as { __t14: Counts }).__t14;
		c.wipeStyle = 0;
		new MutationObserver((records) => {
			for (const r of records) if ((r.target as Element).matches('.ly-wipe, .ly-fill')) c.wipeStyle++;
		}).observe(document.querySelector('[data-ui="enc-tv"]')!, {
			subtree: true,
			attributes: true,
			attributeFilter: ['style']
		});
	});
const counts = (page: Page) => page.evaluate(() => (window as unknown as { __t14: Counts }).__t14);

/** The JS heap in use after a full collection, bytes. */
async function heap(cdp: CDPSession): Promise<number> {
	await cdp.send('HeapProfiler.collectGarbage');
	const { usedSize } = (await cdp.send('Runtime.getHeapUsage')) as { usedSize: number };
	return usedSize;
}

for (const rate of TV_RATES)
	test(`T-14 words only over 30 s at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
		test.setTimeout(120_000);
		const tv = await openTvRoom(browser, world.baseURL, {
			at: 'theo',
			overrides: WORDS,
			motion: 'no-preference',
			init: countParses
		});
		try {
			await expect(tv.root).toHaveAttribute('data-screen', 'T-14');
			await tv.page.evaluate(() => document.fonts.ready);
			// The counter is live: opening the room was a whole snapshot. Read and cleared at once; every parse after counts.
			const boot = await tv.page.evaluate(() => {
				const c = (window as unknown as { __t14: Counts }).__t14;
				const n = c.parses.length;
				c.parses = [];
				return n;
			});
			expect(boot, 'parses over 8 KB while the room opened').toBeGreaterThanOrEqual(1);
			// The 30 s opens after the fixture door's resync (#3550), or after 20 s; a timeout only leaves nothing exempt.
			const resynced = await tv.page
				.waitForFunction(() => (window as unknown as { __t14: Counts }).__t14.resyncs > 0, null, { timeout: 20_000 })
				.then(
					() => true,
					() => false
				);
			if (!resynced) testInfo.annotations.push({ type: 'resync', description: 'none in 20 s; no parse exempt' });
			await watchWipes(tv.page);
			// Soft, so a red trace still reports the counters after it.
			expect.soft(await tvPerf(tv.page, { seconds: 30, rate, state: 'T-14', testInfo })).toEqual([]);
			const run = await counts(tv.page);
			testInfo.annotations.push({ type: 'resyncs', description: String(run.resyncs) });
			expect(run.resyncs, 'resyncs exempt from the parse check').toBeLessThanOrEqual(1);
			expect(run.wipeStyle, 'style writes on a wiping row').toBe(0);
			expect(run.parses, 'JSON.parse over 8 KB after the first paint').toEqual([]);
		} finally {
			await tv.close();
		}
	});

test('T-14 three songs back to back: the heap under 40 MB and flat, no growth in rows or animations', async ({
	world,
	browser
}) => {
	test.setTimeout(90_000);
	const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', overrides: WORDS, motion: 'no-preference' });
	try {
		const cdp = await tv.ctx.newCDPSession(tv.page);
		const readings: { heap: number; rows: number; animations: number }[] = [];
		for (const at of ['theo', 'duet', 'jo'] as const) {
			await tv.load(at, undefined, WORDS);
			await expect(tv.root).toHaveAttribute('data-screen', 'T-14');
			await tv.page.waitForTimeout(3_000);
			const { rows, animations } = await tv.page.evaluate(() => ({
				rows: document.querySelectorAll('p.ly').length,
				animations: document.getAnimations().filter((a) => a.playState === 'running').length
			}));
			readings.push({ heap: await heap(cdp), rows, animations });
		}
		await cdp.detach();
		for (const r of readings) expect(r.heap, `heap ${(r.heap / MB).toFixed(1)} MB`).toBeLessThan(40 * MB);
		const [first, , last] = readings;
		expect(first!.rows, 'lyric rows on song 1').toBeGreaterThan(0);
		expect(first!.animations, 'running animations on song 1').toBeGreaterThan(0);
		expect(Math.abs(last!.heap - first!.heap), 'heap after song 3 against song 1').toBeLessThan(2 * MB);
		expect(last!.rows, 'lyric rows after song 3').toBeLessThanOrEqual(first!.rows);
		expect(last!.animations, 'running animations after song 3').toBeLessThanOrEqual(first!.animations);
	} finally {
		await tv.close();
	}
});
