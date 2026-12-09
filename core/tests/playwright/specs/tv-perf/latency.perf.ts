// ENC-TVP-010 (04 §8, §9; DL-OWN-01, DL-OWN-03): two latency rows as hard fails. A warm /tv load at 6× CPU paints its
// first lyric row under 1.5 s from navigation; a D-pad press moves focus, painted, under 50 ms at both rates on every
// screen with a control (focus.ts: only T-07 has one). A seeded 100 ms blocking keydown handler must fail it. Budgets
// are recorded, not failed, until the UI is done (#2148): the numbers go in the `tv-perf metrics` annotation each night
// (`tv:perf:record`, #4229), and an over-budget one fails only with ENCORE_BUDGETS=1. A lyric that never paints, or a
// press that never moves focus, is a real bug, and fails.
import type { Page, TestInfo } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { BUDGETS_ON } from '../../world/budgets';
import { TV_METRICS, TV_RATES } from '../../world/tv';
import { TV_BUDGETS } from '../../world/tv-budgets';
import { openTvRoom } from '../../world/tv-room';

const { firstLyricMs, dpadFocusMs } = TV_BUDGETS.latency;
const PRESSES = 5;

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const throttle = async (page: Page, rate: number) => {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Emulation.setCPUThrottlingRate', { rate });
	return cdp;
};

/** Records a latency leg's numbers, and fails on its over-budget lines only with the budgets on. */
function record(testInfo: TestInfo, numbers: Record<string, unknown>, over: string[]) {
	testInfo.annotations.push({
		type: TV_METRICS,
		description: JSON.stringify({ leg: 'latency', ...numbers, over: over.length })
	});
	if (BUDGETS_ON) expect(over).toEqual([]);
	else for (const f of over) console.log(`latency, recorded: ${f}`);
}

// 04 §8 names 6×; 4× is held to the same number, as every tv-perf row runs both (TVS-35a).
for (const rate of TV_RATES)
	test(`first lyric row warm at ${rate}× CPU: painted under ${firstLyricMs} ms from navigation`, async ({
		world,
		browser
	}, testInfo) => {
		test.setTimeout(90_000);
		// The first load warms the cache; the second is the one timed.
		const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', motion: 'no-preference' });
		try {
			await expect(tv.page.locator('[data-screen="T-04"] .ly[data-role="cur"]')).toBeVisible();
			await tv.page.addInitScript(() => {
				const w = window as unknown as { __firstLyric?: number };
				const look = () => {
					const row = document.querySelector('[data-screen="T-04"] .ly[data-role="cur"]');
					if (row?.textContent?.trim() && row.getBoundingClientRect().height)
						// The frame that draws it.
						return void requestAnimationFrame(() => (w.__firstLyric = performance.now()));
					requestAnimationFrame(look);
				};
				requestAnimationFrame(look);
			});
			const cdp = await throttle(tv.page, rate);
			await tv.page.reload();
			await expect
				.poll(() => tv.page.evaluate(() => (window as unknown as { __firstLyric?: number }).__firstLyric))
				.toBeDefined();
			const ms = await tv.page.evaluate(() => (window as unknown as { __firstLyric: number }).__firstLyric);
			await cdp.detach();
			console.log(`first lyric warm at ${rate}× CPU: ${Math.round(ms)} ms`);
			record(
				testInfo,
				{ state: 'T-04/first-lyric', rate, firstLyricMs: Math.round(ms) },
				ms < firstLyricMs
					? []
					: [`first lyric: painted ${Math.round(ms)} ms after navigation, not under ${firstLyricMs}`]
			);
		} finally {
			await tv.close();
		}
	});

/** T-07 at `rate`× CPU: each arrow press, focus cleared before it, from the key event to the frame that paints the
 *  focused control (`:focus-visible`), ms. */
async function focusTimes(page: Page, rate: number): Promise<number[]> {
	await page.evaluate(() => {
		const w = window as unknown as { __key: number; __focus: number[] };
		w.__focus = [];
		addEventListener('keydown', (e) => void (w.__key = e.timeStamp), { capture: true });
		document.addEventListener('focusin', (e) => {
			if (!(e.target as Element).matches(':focus-visible')) return;
			const key = w.__key;
			requestAnimationFrame(() => w.__focus.push(performance.now() - key));
		});
	});
	const cdp = await throttle(page, rate);
	for (let i = 0; i < PRESSES; i++) {
		await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
		await page.keyboard.press('ArrowDown');
		await expect
			.poll(() => page.evaluate(() => (window as unknown as { __focus: number[] }).__focus.length))
			.toBe(i + 1);
	}
	await cdp.detach();
	return page.evaluate(() => (window as unknown as { __focus: number[] }).__focus);
}

const openT07 = (browser: Parameters<typeof openTvRoom>[0], baseURL: string, init?: () => void) =>
	openTvRoom(browser, baseURL, { at: 'doors', state: 'T-07', motion: 'no-preference', init });

for (const rate of TV_RATES)
	test(`T-07 D-pad to focus at ${rate}× CPU: every press painted under ${dpadFocusMs} ms`, async ({
		world,
		browser
	}, testInfo) => {
		const tv = await openT07(browser, world.baseURL);
		try {
			await expect(tv.root).toHaveAttribute('data-screen', 'T-07');
			const ms = await focusTimes(tv.page, rate);
			console.log(`D-pad to focus at ${rate}× CPU: ${ms.map(Math.round).join(', ')} ms`);
			record(
				testInfo,
				{ state: 'T-07/d-pad', rate, focusMs: ms.map(Math.round) },
				ms
					.filter((m) => !(m < dpadFocusMs))
					.map((m) => `d-pad to focus: a press painted in ${Math.round(m)} ms, not under ${dpadFocusMs}`)
			);
		} finally {
			await tv.close();
		}
	});

// The gate bites: a keydown handler that blocks for 100 ms puts every press over the budget.
test('a seeded 100 ms blocking keydown handler fails the D-pad gate', async ({ world, browser }) => {
	const tv = await openT07(browser, world.baseURL, () =>
		document.addEventListener('keydown', () => {
			const t = performance.now();
			while (performance.now() - t < 100);
		})
	);
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-07');
		const ms = await focusTimes(tv.page, TV_RATES[1]);
		console.log(`seeded block: ${ms.map(Math.round).join(', ')} ms`);
		expect(ms.every((m) => m >= dpadFocusMs)).toBe(true);
	} finally {
		await tv.close();
	}
});
