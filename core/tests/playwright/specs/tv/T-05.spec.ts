// T-05 Song being made (#2113, screens/tv/T-05 §11): the layout at 960 × 540, the text fit over both states, every
// crowd, host and font scale, the steps as icon and word, no "the host" without one, nothing focusable, and the budgets
// with the spinner the only loop. shortcut: AT-03's hold before T-02 and AT-04's line after a failure are the server's
// (the turn's own failure path); AT-08's parity waits on the T-05 parity pair; the throttled traces on tv-perf.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { caseName, tvBudget, tvQuality, TV_SCALES } from '../../world/tv';
import { TV_SCREENS, tvRuns } from '../../world/tv-screens';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const T05 = TV_SCREENS.find((s) => s.id === 'T-05')!;
const making = (page: Page) => page.locator('.making');
const rect = (page: Page, sel: string) =>
	page
		.locator(sel)
		.first()
		.evaluate((el) => {
			const r = el.getBoundingClientRect();
			return { x: r.x, y: r.y, w: r.width, h: r.height };
		});
const px = (page: Page, sel: string) =>
	page
		.locator(sel)
		.first()
		.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
const loops = (page: Page) =>
	page.evaluate(() =>
		document
			.getAnimations()
			.filter((a) => (a.effect as KeyframeEffect).getComputedTiming().iterations === Infinity)
			.map((a) => {
				const fx = a.effect as KeyframeEffect;
				return {
					who: (fx.target as Element).className.toString().split(' ')[0],
					props: [...new Set(fx.getKeyframes().flatMap((k) => Object.keys(k)))].filter(
						(p) => !['offset', 'easing', 'composite', 'computedOffset'].includes(p)
					)
				};
			})
	);

test('T-05-AT-01, AT-02: steps 480 wide and centred, the hero 32 px, the corner QR; each step an icon and a word', async ({
	world,
	browser
}, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd8', state: 'T-05' });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-05');
		await expect(making(tv.page)).toHaveAttribute('data-state', 'ready');
		const steps = await rect(tv.page, '.steps');
		expect(Math.abs(steps.w - 480)).toBeLessThanOrEqual(1);
		expect(Math.abs(steps.x + steps.w / 2 - 480)).toBeLessThanOrEqual(1);
		expect(await px(tv.page, '.hero')).toBeCloseTo(32, 1);
		const qr = await rect(tv.page, '[data-corner-qr]');
		expect(Math.abs(qr.x + qr.w - (960 - 48))).toBeLessThanOrEqual(1);
		expect(Math.abs(qr.y - 27)).toBeLessThanOrEqual(1);
		// AT-02: icon and word on every row (Never-Colour-Alone).
		const rows = tv.page.locator('.step');
		await expect(rows).toHaveCount(3);
		await expect(rows.locator('.pill')).toHaveText(['Done', 'Working', 'Next']);
		for (const row of await rows.all()) await expect(row.locator('svg.ic')).toHaveCount(1);
		await tv.page.screenshot({ path: testInfo.outputPath('t05-ready-960.png') });

		await tv.load('crowd8', 'T-05/error');
		await expect(making(tv.page)).toHaveAttribute('data-state', 'error');
		await expect(rows.locator('.pill')).toHaveText(['Done', "Didn't work"]);
		await expect(rows.last()).toHaveAttribute('data-state', 'failed');
		await expect(tv.page.locator('.hero')).toContainText("song can't be made");
		await expect(tv.page.locator('.foot')).toContainText('They keep their spot and pick another.');
		await tv.page.screenshot({ path: testInfo.outputPath('t05-error-960.png') });
	} finally {
		await tv.close();
	}
});

for (const scale of TV_SCALES)
	test(`T-05-AT-01 at ×${scale}: both states fit at every crowd and host; no "the host" without one`, async ({
		world,
		browser
	}) => {
		test.setTimeout(240_000);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd3', state: 'T-05', scale });
		await watchQuality(tv.page);
		try {
			const failures: string[] = [];
			for (const { state, at: crowd, c } of tvRuns(T05).filter((r) => r.c.scale === scale)) {
				await tv.load(crowd, state.state!, { host: c.host });
				await expect(making(tv.page)).toHaveAttribute('data-state', state.name === 'it failed' ? 'error' : 'ready');
				const where = `${state.name} at ${caseName(c)}`;
				for (const f of await tvQuality(tv.page)) failures.push(`${where}: ${f}`);
				// The wait line ("About 2 minutes. If longer, …") folded at 1.3 while the steps kept their rem air: the gaps
				// and padding are frame boxes now, so it stays.
				if (!(await tv.page.locator('.making .foot').isVisible())) failures.push(`${where}: the footer folded`);
				// AT-05 (R4C-15).
				if (c.host === 'none' && /the host/i.test(await making(tv.page).innerText()))
					failures.push(`${where}: says "the host" with no host`);
			}
			expect(failures, failures.join('\n')).toEqual([]);
		} finally {
			await tv.close();
		}
	});

test('T-05-AT-06, AT-07: nothing focusable; the spinner the only loop, on transform; the budgets', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd20', state: 'T-05', motion: 'no-preference' });
	try {
		await expect(making(tv.page)).toHaveAttribute('data-state', 'ready');
		// AT-06 (TVS-33): no focus stop.
		const focusable = await tv.page.evaluate(
			() =>
				document.querySelectorAll(
					'.making a[href], .making button, .making input, .making [tabindex]:not([tabindex="-1"])'
				).length
		);
		expect(focusable).toBe(0);
		await tv.page.keyboard.press('Tab');
		expect(await tv.page.evaluate(() => document.activeElement?.closest('.making') ?? null)).toBeNull();
		// AT-07: one loop, the spinner, on transform; ≤ 150 nodes, ≤ 2 layers, ≤ 2 animations.
		expect(await loops(tv.page)).toEqual([{ who: 'spin', props: ['transform'] }]);
		expect(await tvBudget(tv.page, { ...T05.budget, sampleMs: 300 })).toEqual([]);
		await tv.load('crowd20', 'T-05/error');
		await expect(making(tv.page)).toHaveAttribute('data-state', 'error');
		expect(await loops(tv.page)).toEqual([]);
		expect(await tvBudget(tv.page, { ...T05.budget, sampleMs: 300 })).toEqual([]);
	} finally {
		await tv.close();
	}
});

for (const scale of TV_SCALES)
	test(`T-05 (#4566) at ×${scale}: the hero's text never runs under the corner QR, at fixture and long names`, async ({
		world,
		browser
	}) => {
		const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd8', state: 'T-05', scale });
		try {
			for (const state of ['T-05', 'T-05/error'])
				for (const names of [undefined, 'long63']) {
					await tv.load('crowd8', state, names ? { names } : {});
					await expect(making(tv.page)).toHaveAttribute('data-state', state === 'T-05' ? 'ready' : 'error');
					await tv.page.waitForTimeout(300);
					const SHOT_DIR = process.env.SHOT_DIR;
					const file = `t05-${state.replace('/', '-')}-${names ?? 'fixture'}-x${scale}.png`;
					if (SHOT_DIR) await tv.page.screenshot({ path: `${SHOT_DIR}/${file}` });
					// The lines the clamp shows, each its own box; the code stays whatever the fold does (#4566's ruling).
					const hits = await tv.page.evaluate(() => {
						const hero = document.querySelector('.making .hero')!;
						const range = document.createRange();
						range.selectNodeContents(hero);
						const shown = hero.getBoundingClientRect().bottom;
						const lines = [...range.getClientRects()].filter((r) => r.width > 0 && r.top < shown);
						return [...document.querySelectorAll<HTMLElement>('.making [data-corner-qr] > *')]
							.filter((el) => !el.hidden && el.getBoundingClientRect().width > 0)
							.map((el) => el.getBoundingClientRect())
							.filter((c) =>
								lines.some((h) => h.left < c.right && h.right > c.left && h.top < c.bottom && h.bottom > c.top)
							).length;
					});
					expect.soft(hits, `${state} ${names ?? 'fixture names'}`).toBe(0);
					await expect.soft(tv.page.locator('.making [data-tv-code]')).toBeVisible();
				}
		} finally {
			await tv.close();
		}
	});

// The PR's frames: T05_SHOTS=<dir> writes them; any other run skips this.
test('frames: both states at ×1 and ×1.3, with a host', async ({ world, browser }) => {
	const dir = process.env.T05_SHOTS;
	test.skip(!dir, 'T05_SHOTS not set');
	for (const scale of TV_SCALES) {
		const tv = await openTvRoom(browser, world.baseURL, { at: 'crowd8', state: 'T-05', scale });
		try {
			for (const state of ['T-05', 'T-05/error']) {
				await tv.load('crowd8', state, { host: 'alex' });
				await tv.page.waitForTimeout(400);
				await tv.page.screenshot({ path: `${dir}/t05-${state.replace('/', '-')}-x${scale}.png` });
			}
		} finally {
			await tv.close();
		}
	}
});
