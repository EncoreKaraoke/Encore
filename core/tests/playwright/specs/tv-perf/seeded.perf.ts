// ENC-TVP-002: the gate bites. A seeded 60 ms busy loop every 5 s on T-04 mid-song fails tvPerf at both CPU rates,
// naming the metric and the screen; and a seeded layer kept past its animation's end fails TV-73.
import { test, expect } from '../../world/fixtures';
import { tvOverdraw, tvPerf, TV_RATES } from '../../world/tv';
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
			// A fade that ends and leaves `will-change` on (the leftover layer TV-73 forbids), and three see-through
			// full-screen layers (over 2 screens of layers, and large ones that aren't opaque: TV-71).
			await tv.page.evaluate(() => {
				const scene = document.querySelector('[data-ui="enc-tv"]')!;
				const el = document.createElement('i');
				el.className = 'seeded';
				el.style.cssText =
					'position:absolute;left:0;top:0;width:40px;height:40px;background:#000;will-change:transform';
				scene.append(el);
				setTimeout(() => el.animate([{ opacity: 0 }, { opacity: 1 }], 300), 200);
				for (let i = 0; i < 3; i++) {
					const veil = document.createElement('b');
					veil.className = 'veil';
					veil.style.cssText = 'position:fixed;inset:0;background:rgb(0 0 0 / 10%);will-change:transform';
					scene.append(veil);
				}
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
			expect(f).toMatch(new RegExp(`^layers: <i\\.seeded> holds a layer after its animation finished, ${at}$`, 'm'));
		} finally {
			await tv.close();
		}
	});
