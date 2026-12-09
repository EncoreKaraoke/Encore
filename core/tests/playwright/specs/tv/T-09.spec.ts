// T-09 Phase change (#2119, screens/tv/T-09 §11): the layout at 960 × 540, the text fit over every phase, crowd,
// host and font scale, the signs per phase, the D-pad, the §12.1a row, and the base tier's change: the backdrop
// repaints at once and one veil fades out in 320 ms. The throttled trace is tv-perf/T-09.perf.ts.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { caseName, tvBudget, tvQuality, TV_SCALES } from '../../world/tv';
import { TV_SCREENS, tvRuns } from '../../world/tv-screens';
import { screenBudget } from '../../world/tv-budgets';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const T09 = TV_SCREENS.find((s) => s.id === 'T-09')!;
const card = (page: Page) => page.locator('.phase');

test('T-09 layout: the phase word at 96 px, the column centred in the safe frame', async ({
	world,
	browser
}, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', state: 'T-09/warmup' });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-09');
		const px = await tv.page.locator('.word .word').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
		expect(px).toBeCloseTo(96, 1);
		// The SHARED sign plate (#4248): ≈ 30 tall, its caps at text-tv-secondary 20.
		const sign = tv.page.locator('.sign[data-word="open"]');
		expect(await sign.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeCloseTo(20, 1);
		expect(Math.abs((await sign.boundingBox())!.height - 30)).toBeLessThanOrEqual(2);
		const col = await tv.page.locator('.col').evaluate((el) => {
			const r = el.getBoundingClientRect();
			return { cx: r.x + r.width / 2, cy: r.y + r.height / 2 };
		});
		expect(Math.abs(col.cx - 480)).toBeLessThanOrEqual(2);
		expect(Math.abs(col.cy - 270)).toBeLessThanOrEqual(2);
		await tv.page.screenshot({ path: testInfo.outputPath('t09-warmup-960.png') });
	} finally {
		await tv.close();
	}
});

for (const scale of TV_SCALES)
	test(`T-09 text fit at ×${scale}: every phase, crowd and host fits; the word always shows`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(180_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', scale });
		await watchQuality(tv.page);
		try {
			const failures: string[] = [];
			for (const { state, at, c } of tvRuns(T09).filter((r) => r.c.scale === scale)) {
				await tv.load(at, state.state, { host: c.host });
				await expect(card(tv.page)).toHaveAttribute('data-phase-card', state.name);
				const where = `${state.name} at ${caseName(c)}`;
				for (const f of await tvQuality(tv.page)) failures.push(`${where}: ${f}`);
				if (!(await tv.page.locator('.word').first().isVisible())) failures.push(`${where}: the word is hidden`);
				if (at === 'crowd20' && c.host === 'alex' && state.name === 'late')
					await tv.page.screenshot({ path: testInfo.outputPath(`t09-late-crowd20-host-x${scale}.png`) });
			}
			expect(failures, failures.join('\n')).toEqual([]);
		} finally {
			await tv.close();
		}
	});

test('T-09 signs (R4C-10): warm-up OPEN, peak none, late LAST CALL only at last call; D-pad; the §12.1a row', async ({
	world,
	browser
}, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'doors', motion: 'no-preference' });
	try {
		const sign = tv.page.locator('.phase .sign');
		for (const [at, state, word] of [
			['doors', 'T-09/warmup', 'open'],
			['arrive', 'T-09/peak', null],
			['late', 'T-09/late', 'last-call'],
			['crowd8', 'T-09/late', null]
		] as const) {
			await tv.load(at, state);
			await expect(tv.root).toHaveAttribute('data-screen', 'T-09');
			if (word) await expect(sign).toHaveAttribute('data-word', word);
			else await expect(sign).toHaveCount(0);
			if (word) await expect(sign).toHaveAttribute('data-lit', '');
			// TVS-33: nothing to focus.
			const focusable = await tv.page.evaluate(
				() =>
					document.querySelectorAll(
						'[data-tv-root] :is(a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]))'
					).length
			);
			expect(focusable).toBe(0);
			// The §12.1a row in every phase, sampled through the change.
			expect(await tvBudget(tv.page, { ...T09.budget, sampleMs: 400 }), `${at} ${state}`).toEqual([]);
			await tv.page.screenshot({ path: testInfo.outputPath(`t09-${state.split('/')[1]}-${at}-960.png`) });
		}
		// Up next: the next singer's chip and the turn's own song title (TvTurn.song).
		await tv.load('arrive', 'T-09/peak');
		await expect(tv.page.locator('.next .name')).toHaveCount(1);
		await expect(tv.page.locator('.next .title')).not.toBeEmpty();
		// TV-28: no @property rule anywhere in the page's CSS, so nothing transitions a custom property.
		const props = await tv.page.evaluate(() =>
			[...document.styleSheets].flatMap((s) => {
				try {
					return [...s.cssRules].filter((r) => r.constructor.name === 'CSSPropertyRule').map((r) => r.cssText);
				} catch {
					return [];
				}
			})
		);
		expect(props).toEqual([]);
	} finally {
		await tv.close();
	}
});

test('T-09 base tier: the backdrop repaints at once, one veil fades out in 320 ms, nothing runs past 1.5 s', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'doors',
		state: 'T-09/warmup',
		motion: 'no-preference',
		// The veil's life and the frame's phase at each change, timed in the page.
		init: () => {
			const w = window as unknown as { __veil: { on?: number; off?: number; phase?: string } };
			w.__veil = {};
			new MutationObserver(() => {
				const v = document.querySelector('.veil');
				if (v && !w.__veil.on) {
					w.__veil.on = performance.now();
					w.__veil.phase = document.querySelector('[data-tv-root]')?.getAttribute('data-phase') ?? '';
				}
				if (!v && w.__veil.on && !w.__veil.off) w.__veil.off = performance.now();
			}).observe(document, { subtree: true, childList: true });
		}
	});
	try {
		await expect(card(tv.page)).toHaveAttribute('data-phase-card', 'warmup');
		await tv.load('doors', 'T-09/peak');
		await expect(card(tv.page)).toHaveAttribute('data-phase-card', 'peak');
		// While it fades: one veil, no `[data-phase-layer]`, and no animation longer than 1.5 s.
		const during = await tv.page.evaluate(() => ({
			veils: document.querySelectorAll('.veil').length,
			layers: document.querySelectorAll('[data-phase-layer]').length,
			longest: Math.max(
				0,
				...document.getAnimations().map((a) => Number((a.effect as KeyframeEffect).getComputedTiming().duration) || 0)
			)
		}));
		expect(during.veils).toBeLessThanOrEqual(1);
		expect(during.layers).toBe(0);
		expect(during.longest).toBeLessThanOrEqual(1_500);
		await expect(tv.page.locator('.veil')).toHaveCount(0, { timeout: 2_000 });
		const veil = await tv.page.evaluate(
			() => (window as unknown as { __veil: { on: number; off: number; phase: string } }).__veil
		);
		// TV-26: the accents had switched when the fade started; the veil was gone within 320 ms and a frame or two.
		expect(veil.phase).toBe('peak');
		expect(veil.off - veil.on).toBeLessThanOrEqual(320 + 50);
		// The backdrop is the new phase's solid colour under its atlas cell, never a gradient (TV-72).
		const bg = await tv.page.locator('.backdrop').evaluate((el) => {
			const s = getComputedStyle(el);
			const peak = s.getPropertyValue('--enc-tv-glow-room-peak-pos').trim();
			return [s.backgroundImage, s.backgroundPosition, peak];
		});
		expect(bg[0]).toMatch(/^url\("[^"]*\/tv\/glow\/atlas\.webp"\)$/);
		expect(bg[1]).toBe(bg[2]);
	} finally {
		await tv.close();
	}
});

test('T-09 is registered with its §12.1a row', () => {
	expect(T09.budget).toEqual(screenBudget('T-09'));
});
