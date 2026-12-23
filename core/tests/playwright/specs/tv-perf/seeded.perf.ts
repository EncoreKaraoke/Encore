// ENC-TVP-002: the gate bites. A seeded 60 ms busy loop every 5 s on T-04 mid-song fails tvPerf at both CPU rates,
// naming the metric and the screen; seeded layers fail TV-71 and TV-73; and #2147's two damage regressions fail
// tvDamage. The perf report leaves this file out of its numbers.
import { test, expect } from '../../world/fixtures';
import { markLines, tvDamage, tvOverdraw, tvPerf, TV_METRICS, TV_RATES } from '../../world/tv';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

for (const rate of TV_RATES)
	test(`a seeded 60 ms busy loop every 5 s fails T-04's trace at ${rate}× CPU`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(90_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', state: 'T-04', motion: 'no-preference' });
		try {
			await expect(tv.root).toHaveAttribute('data-screen', 'T-04');
			// Wall-clock busy work, so the throttle doesn't stretch it: 60 ms is a long task at either rate.
			await tv.page.evaluate(() =>
				setInterval(() => {
					const t = performance.now();
					while (performance.now() - t < 60);
				}, 5_000)
			);
			const f = (await tvPerf(tv.page, { seconds: 11, rate, state: 'T-04-seeded', testInfo })).join('\n');
			console.log(`seeded busy loop, ${rate}×:\n${f}`);
			expect(f).toMatch(new RegExp(`^long task: \\d+ ms at \\d+ ms.*, T-04-seeded at ${rate}× CPU$`, 'm'));
		} finally {
			await tv.close();
		}
	});

for (const rate of TV_RATES)
	test(`seeded layers fail TV-71 and TV-73 on T-04 at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
		const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', state: 'T-04', motion: 'no-preference' });
		try {
			await expect(tv.root).toHaveAttribute('data-screen', 'T-04');
			// A fade that ends and leaves `will-change` on (the leftover layer TV-73 forbids), one whose layer goes half a
			// second late (seen only one frame after the finish), and three see-through full-screen layers (over 2 screens
			// of layers, and large ones that aren't opaque: TV-71). And two full-screen layers that are opaque without a
			// background colour: an opaque gradient, and a clear box an opaque child covers (#3639).
			await tv.page.evaluate(() => {
				const scene = document.querySelector('main.scene')!;
				const add = (tag: string, cls: string, css: string, to: Element = scene) => {
					const el = document.createElement(tag);
					el.className = cls;
					el.style.cssText = css;
					to.append(el);
					return el;
				};
				const box = 'position:absolute;left:0;top:0;width:40px;height:40px;background:#000;will-change:transform';
				const kept = add('i', 'seeded', box);
				const late = add('i', 'late', box);
				setTimeout(() => kept.animate([{ opacity: 0 }, { opacity: 1 }], 300), 200);
				setTimeout(
					() =>
						void late
							.animate([{ opacity: 0 }, { opacity: 1 }], 300)
							.finished.then(() => setTimeout(() => (late.style.willChange = 'auto'), 500)),
					200
				);
				for (let i = 0; i < 3; i++)
					add('b', 'veil', 'position:fixed;inset:0;background:rgb(0 0 0 / 10%);will-change:transform');
				add('b', 'grad', 'position:fixed;inset:0;background:linear-gradient(#000, rgb(9 9 30));will-change:transform');
				const clear = add('b', 'clear', 'position:fixed;inset:0;will-change:transform');
				add('i', 'cover', 'position:absolute;inset:0;background:#000', clear);
				// An opaque gradient drawn 10 px square, once: the rest of its full-screen box is bare.
				add(
					'b',
					'patch',
					'position:fixed;inset:0;background:linear-gradient(#000, #000) no-repeat 0 0 / 10px 10px;will-change:transform'
				);
			});
			const at = `T-04-seeded at ${rate}× CPU`;
			const f = (
				await tvOverdraw(tv.page, { state: 'T-04-seeded', rate, sampleMs: 1_500, testInfo, strict: true })
			).join('\n');
			expect(f).toMatch(new RegExp(`^overdraw: [\\d.]+ full screens of layers, over 2, ${at}$`, 'm'));
			// The veils' `/ 10%` alpha, read in the space-separated syntax; the message names the element.
			expect(f).toMatch(
				new RegExp(`^overdraw: <b\\.veil>'s \\d+×\\d+ layer over 25 % of the screen isn't opaque, ${at}$`, 'm')
			);
			// The opaque ones are not named; the sized gradient, which covers 10 px of its box, is.
			expect(f).not.toMatch(/<b\.(grad|clear)>/);
			expect(f).toMatch(
				new RegExp(`^overdraw: <b\\.patch>'s \\d+×\\d+ layer over 25 % of the screen isn't opaque, ${at}$`, 'm')
			);
			for (const el of ['seeded', 'late'])
				expect(f).toMatch(
					new RegExp(`^layers: <i\\.${el}> holds a layer a frame after its animation finished, ${at}$`, 'm')
				);
		} finally {
			await tv.close();
		}
	});

// The other way, for the one-frame read racing the tree: on T-04, eight plain fades (no will-change), each on a box of
// its own away from every other layer, hold a layer only while they run. Each finish is read, and none is named.
const FADES = 8;
for (const rate of TV_RATES)
	test(`clean fades on T-04 stay quiet under strict TV-73 at ${rate}× CPU`, async ({ world, browser }, testInfo) => {
		const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', state: 'T-04', motion: 'no-preference' });
		try {
			await expect(tv.root).toHaveAttribute('data-screen', 'T-04');
			await tv.page.evaluate((n) => {
				const scene = document.querySelector('main.scene')!;
				for (let i = 0; i < n; i++) {
					const el = document.createElement('i');
					el.className = 'fade';
					el.style.cssText = `position:absolute;left:${100 + i * 90}px;top:300px;width:40px;height:40px;background:#000`;
					scene.append(el);
					setTimeout(() => el.animate([{ opacity: 0 }, { opacity: 1 }], 300), 300 + i * 400);
				}
			}, FADES);
			const f = await tvOverdraw(tv.page, { state: 'T-04-clean', rate, sampleMs: 5_000, testInfo, strict: true });
			const read = testInfo.annotations
				.filter((a) => a.type === TV_METRICS)
				.map((a) => JSON.parse(a.description ?? '{}') as { state?: string; finishesRead?: number })
				.find((m) => m.state === 'T-04-clean')?.finishesRead;
			console.log(`clean fades, ${rate}×: ${read} finishes read; ${f.join('\n') || 'quiet'}`);
			// TV-73 only: the screen's own TV-71 numbers are per-screen.perf.ts's.
			expect(f.filter((l) => l.startsWith('layers:'))).toEqual([]);
			expect(read).toBeGreaterThanOrEqual(FADES);
		} finally {
			await tv.close();
		}
	});

// #2147's two damage regressions on T-04 mid-song, each failing tvDamage at both rates and naming what repainted: a
// class change on the sung line at each word (the wipe is composited, so words need no restyle), and a `transition`
// on the progress fill's width (TV-69 runs it as one composited transform).
const SEEDS = {
	'per-word class': {
		seed: () => {
			const style = document.createElement('style');
			style.textContent = '.seeded-word{color:#f0f}';
			document.head.append(style);
			setInterval(() => {
				document.querySelector('[data-screen="T-04"] .ly[data-role="cur"] .ly-base')?.classList.toggle('seeded-word');
			}, 400);
		},
		// The sung row is its own layer, so its paints name the row.
		painted: '<span.row>'
	},
	'progress fill transition': {
		seed: () => {
			const fill = document.querySelector<HTMLElement>('[data-screen="T-04"] [data-tv-header] .fill')!;
			let w = 10;
			fill.style.transition = 'width 0.4s linear';
			setInterval(() => (fill.style.width = `${(w = (w % 90) + 5)}%`), 500);
		},
		// #6054: the one header's thread.
		painted: '<span.fill>'
	}
} as const;
for (const [name, { seed, painted }] of Object.entries(SEEDS))
	for (const rate of TV_RATES)
		test(`a seeded ${name} fails T-04's tvDamage at ${rate}× CPU, naming ${painted}`, async ({
			world,
			browser
		}, testInfo) => {
			test.setTimeout(90_000);
			const tv = await openTvRoom(browser, world.baseURL, {
				at: 'theo',
				state: 'T-04',
				overrides: { reactions: '0' },
				motion: 'no-preference'
			});
			try {
				await expect(tv.root.locator('.ly[data-role="cur"]')).toBeVisible();
				await markLines(tv.page);
				await tv.page.evaluate(seed);
				const f = (await tvDamage(tv.page, { seconds: 8, rate, state: 'T-04-seeded', testInfo })).join('\n');
				console.log(`seeded ${name}, ${rate}×:\n${f}`);
				const at = `T-04-seeded at ${rate}× CPU`;
				expect(f).toMatch(
					new RegExp(`^paint outside the exempt boxes between lines: ${painted.replace('.', '\\.')} .*, ${at}$`, 'm')
				);
			} finally {
				await tv.close();
			}
		});
