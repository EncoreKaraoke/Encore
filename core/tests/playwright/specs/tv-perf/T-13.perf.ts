// T-13 §11 (TVS-38): the board over 20 s mid-song with a line change every 3 s, at both CPU rates: 0 long tasks, 0
// frames over 50 ms, median 60 fps, p5 55 fps, no layout in rAF. The change is G-28's invite turn (Priya's, 4th)
// going in and out, so the rows under it move while the progress fill runs. TVS-25b: 0 `style` writes on the fill.
// TVS-41: UI updates ≤ 4 a second over the run; then 5 s with no change: the fill isn't made again and nothing parses
// over 8 KB (each fixture load is a whole snapshot, and a seek, so those two are read with the door shut).
// TVS-42: three songs back to back (theo, duet, jo), the heap under 40 MB at each, song 3 within 2 MB of song 1.
// shortcut: TVS-42's page memory (< 200 MB) and the all-night hold wait for the heap harness (ENC-TVP).
import type { CDPSession, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { tvPerf, TV_RATES } from '../../world/tv';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const BOARD = { role: 'board' };
const SECONDS = 20;
const EVERY_MS = 3_000;
const MB = 1024 * 1024;

type Counts = { fills: number; parses: string[]; fillStyle: number; updates: number[] };

/** Before the page's own code: count the fill's animations and every `JSON.parse` over 8 KB, in `window.__t13`. */
function countFillsAndParses() {
	const w = window as unknown as { __t13: Counts };
	w.__t13 = { fills: 0, parses: [], fillStyle: 0, updates: [] };
	const animate = Element.prototype.animate;
	Element.prototype.animate = function (this: Element, frames, opts) {
		if (this.classList.contains('fill')) w.__t13.fills++;
		return animate.call(this, frames, opts);
	};
	const parse = JSON.parse;
	JSON.parse = function (text: string, reviver?: Parameters<typeof JSON.parse>[1]) {
		if (typeof text === 'string' && text.length > 8 * 1024)
			w.__t13.parses.push(`${text.length} B: ${text.slice(0, 60)}`);
		return parse(text, reviver);
	};
}

/** From now on: each `style` write on the fill, and each batch of DOM changes on the board (one UI update). */
const watchBoard = (page: Page) =>
	page.evaluate(() => {
		const c = (window as unknown as { __t13: Counts }).__t13;
		Object.assign(c, { fills: 0, parses: [], fillStyle: 0, updates: [] });
		const board = document.querySelector('[data-ui="enc-tv"]')!;
		new MutationObserver((records) => {
			c.updates.push(performance.now());
			for (const r of records)
				if (r.type === 'attributes' && r.attributeName === 'style' && (r.target as Element).classList.contains('fill'))
					c.fillStyle++;
		}).observe(board, { subtree: true, childList: true, attributes: true, characterData: true });
	});
const counts = (page: Page) => page.evaluate(() => (window as unknown as { __t13: Counts }).__t13);

/** The most UI updates in any 1 s window. */
const peakPerSecond = (times: number[]) =>
	Math.max(0, ...times.map((t, i) => times.slice(i).filter((u) => u - t < 1000).length));

/** The JS heap in use after a full collection, bytes. */
async function heap(cdp: CDPSession): Promise<number> {
	await cdp.send('HeapProfiler.collectGarbage');
	const { usedSize } = (await cdp.send('Runtime.getHeapUsage')) as { usedSize: number };
	return usedSize;
}

for (const rate of TV_RATES)
	test(`T-13 board over ${SECONDS} s with a line change every 3 s at ${rate}× CPU`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(120_000);
		const tv = await openTvRoom(browser, world.baseURL, {
			at: 'theo',
			overrides: BOARD,
			motion: 'no-preference',
			init: countFillsAndParses
		});
		try {
			await expect(tv.root).toHaveAttribute('data-screen', 'T-13');
			// The counters are live: opening the room was a whole snapshot and a song, so each has counted one.
			const boot = await counts(tv.page);
			expect(boot.parses.length, 'parses over 8 KB while the room opened').toBeGreaterThanOrEqual(1);
			expect(boot.fills, 'fills made while the room opened').toBeGreaterThanOrEqual(1);
			await watchBoard(tv.page);
			let changes = 0;
			const reorder = async () => {
				for (let t = EVERY_MS; t < SECONDS * 1000; t += EVERY_MS) {
					await tv.page.waitForTimeout(EVERY_MS);
					await tv.load('theo', changes % 2 ? undefined : 'invite', BOARD);
					changes++;
				}
			};
			const [failures] = await Promise.all([
				tvPerf(tv.page, { seconds: SECONDS, rate, state: 'T-13-reorder', testInfo }),
				reorder()
			]);
			expect(changes).toBeGreaterThanOrEqual(6);
			expect(failures).toEqual([]);
			const run = await counts(tv.page);
			expect(run.fillStyle, 'style writes on the progress fill').toBe(0);
			expect(run.updates.length, 'UI updates seen, one at least per line change').toBeGreaterThanOrEqual(changes);
			expect(peakPerSecond(run.updates), 'UI updates in a second').toBeLessThanOrEqual(4);

			await watchBoard(tv.page);
			await tv.page.waitForTimeout(5_000);
			const still = await counts(tv.page);
			expect(still.fills, 'the fill made again with no song change or seek').toBe(0);
			expect(still.parses, 'JSON.parse over 8 KB after the first paint').toEqual([]);
			expect(still.fillStyle).toBe(0);
		} finally {
			await tv.close();
		}
	});

test('T-13 three songs back to back: the heap under 40 MB, song 3 within 2 MB of song 1', async ({
	world,
	browser
}) => {
	test.setTimeout(90_000);
	const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', overrides: BOARD, motion: 'no-preference' });
	try {
		const cdp = await tv.ctx.newCDPSession(tv.page);
		const readings: number[] = [];
		for (const at of ['theo', 'duet', 'jo'] as const) {
			await tv.load(at, undefined, BOARD);
			await expect(tv.root).toHaveAttribute('data-screen', 'T-13');
			await tv.page.waitForTimeout(3_000);
			readings.push(await heap(cdp));
		}
		await cdp.detach();
		for (const r of readings) expect(r, `heap ${(r / MB).toFixed(1)} MB`).toBeLessThan(40 * MB);
		expect(Math.abs(readings[2]! - readings[0]!), 'heap after song 3 against song 1').toBeLessThan(2 * MB);
	} finally {
		await tv.close();
	}
});
