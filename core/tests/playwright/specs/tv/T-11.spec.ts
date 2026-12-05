// T-11 So far (#2121, screens/tv/T-11 §11): the layout at 960 × 540, the text fit over every crowd, host and font
// scale, the cards' words at the doors, the D-pad, `contain` on each card, the §12.1a row, and the hum: the one
// infinite animation, opacity only. The numbers and the opted-out singer are tests/unit/lib/tv/so-far.test.ts; the
// throttled trace is tv-perf/T-11.perf.ts.
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { caseName, tvBudget, tvQuality, TV_SCALES } from '../../world/tv';
import { TV_SCREENS, tvRuns } from '../../world/tv-screens';
import { screenBudget } from '../../world/tv-budgets';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

const T11 = TV_SCREENS.find((s) => s.id === 'T-11')!;

test('T-11 layout: 3 cards of 277, from y 120, never under the corner QR; the stats at 96 px', async ({
	world,
	browser
}, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'duet', state: 'T-11' });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-11');
		const cards = tv.page.locator('[data-recap-card]');
		await expect(cards).toHaveCount(3);
		const qr = (await tv.page.locator('.corner-qr').boundingBox())!;
		for (const c of await cards.all()) {
			const r = (await c.boundingBox())!;
			expect(Math.abs(r.width - 277), 'card width').toBeLessThanOrEqual(1);
			expect(r.y, 'card top').toBeGreaterThanOrEqual(120 - 0.5);
			expect(r.y, 'under the corner QR').toBeGreaterThanOrEqual(qr.y + qr.height);
			// AT-08: each card repaints only itself.
			expect(await c.evaluate((el) => getComputedStyle(el).contain)).toBe('layout paint');
		}
		const px = await tv.page
			.locator('[data-stat]')
			.first()
			.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
		expect(px).toBeCloseTo(96, 1);
		await expect(tv.page.locator('[data-recap-card="songs"] [data-stat]')).toHaveText('7');
		await expect(tv.page.locator('[data-recap-card="loud"]')).toContainText('Mr Brightside');
		await expect(tv.page.locator('[data-recap-card="cheers"] [data-stat]')).toHaveText('38');
		await tv.page.screenshot({ path: testInfo.outputPath('t11-duet-960.png') });
	} finally {
		await tv.close();
	}
});

for (const scale of TV_SCALES)
	test(`T-11 text fit at ×${scale}: every crowd and host fits; the three cards always show`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(180_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'duet', scale });
		await watchQuality(tv.page);
		try {
			const failures: string[] = [];
			for (const { state, at, c } of tvRuns(T11).filter((r) => r.c.scale === scale)) {
				await tv.load(at, state.state, { host: c.host });
				await expect(tv.root).toHaveAttribute('data-screen', 'T-11');
				const where = `${state.name} at ${caseName(c)}`;
				for (const f of await tvQuality(tv.page)) failures.push(`${where}: ${f}`);
				if ((await tv.page.locator('[data-recap-card]:visible').count()) !== 3)
					failures.push(`${where}: a card is hidden`);
				if (at === 'crowd20' && c.host === 'alex')
					await tv.page.screenshot({ path: testInfo.outputPath(`t11-crowd20-host-x${scale}.png`) });
			}
			expect(failures, failures.join('\n')).toEqual([]);
		} finally {
			await tv.close();
		}
	});

test('T-11 at the doors: "The first is still to come" and "No cheers yet"', async ({ world, browser }, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', state: 'T-11' });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-11');
		await expect(tv.page.locator('[data-recap-card="songs"]')).toContainText('The first is still to come');
		await expect(tv.page.locator('[data-recap-card="loud"]')).toContainText('No cheers yet');
		await expect(tv.page.locator('[data-recap-card="loud"] .who')).toHaveCount(0);
		await tv.page.screenshot({ path: testInfo.outputPath('t11-doors-960.png') });
	} finally {
		await tv.close();
	}
});

test('T-11 D-pad and the §12.1a row; the hum is the one infinite animation, opacity only', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'duet', state: 'T-11', motion: 'no-preference' });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-11');
		// TVS-33: nothing to focus.
		const focusable = await tv.page.evaluate(
			() =>
				document.querySelectorAll(
					'[data-tv-root] :is(a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]))'
				).length
		);
		expect(focusable).toBe(0);
		expect(await tvBudget(tv.page, { ...T11.budget, sampleMs: 400 })).toEqual([]);
		const loops = await tv.page.evaluate(() =>
			document
				.getAnimations()
				.filter((a) => a.effect?.getTiming().iterations === Infinity)
				.map((a) => {
					const e = a.effect as KeyframeEffect;
					return {
						pseudo: e.pseudoElement,
						props: [...new Set(e.getKeyframes().flatMap((k) => Object.keys(k)))].filter(
							(p) => !['offset', 'easing', 'composite', 'computedOffset'].includes(p)
						)
					};
				})
		);
		expect(loops).toEqual([{ pseudo: '::before', props: ['opacity'] }]);
	} finally {
		await tv.close();
	}
	// Reduced motion: the halo is still, so nothing loops.
	const still = await openTvRoom(browser, world.baseURL, { at: 'duet', state: 'T-11' });
	try {
		await expect(still.root).toHaveAttribute('data-screen', 'T-11');
		const n = await still.page.evaluate(
			() => document.getAnimations().filter((a) => a.effect?.getTiming().iterations === Infinity).length
		);
		expect(n).toBe(0);
	} finally {
		await still.close();
	}
});

test('T-11 is registered with its §12.1a row', () => {
	expect(T11.budget).toEqual(screenBudget('T-11'));
});
