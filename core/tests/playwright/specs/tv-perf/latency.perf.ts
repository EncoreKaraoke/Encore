// ENC-TVP-010 (04 §8, §9; DL-OWN-01, DL-OWN-03): two latency rows as hard fails. A warm /tv load at 6× CPU paints its
// first lyric row under 1.5 s from navigation; a D-pad press moves focus, painted, under 50 ms at both rates on every
// screen with a control (focus.ts: only T-07 has one). A seeded 100 ms blocking keydown handler must fail it.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { TV_RATES } from '../../world/tv';
import { TV_BUDGETS } from '../../world/tv-budgets';
import { openTvRoom } from '../../world/tv-room';

const { firstLyricMs, dpadFocusMs } = TV_BUDGETS.latency;
const PRESSES = 5;

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

const throttle = async (page: Page, rate: number) => {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Emulation.setCPUThrottlingRate', { rate });
	return cdp;
};

// 04 §8 names 6×; 4× is held to the same number, as every tv-perf row runs both (TVS-35a).
for (const rate of TV_RATES)
	test(`first lyric row warm at ${rate}× CPU: painted under ${firstLyricMs} ms from navigation`, async ({
		world,
		browser
	}) => {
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
			expect(ms, `first lyric row painted ${Math.round(ms)} ms after navigation`).toBeLessThan(firstLyricMs);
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
	}) => {
		const tv = await openT07(browser, world.baseURL);
		try {
			await expect(tv.root).toHaveAttribute('data-screen', 'T-07');
			const ms = await focusTimes(tv.page, rate);
			console.log(`D-pad to focus at ${rate}× CPU: ${ms.map(Math.round).join(', ')} ms`);
			expect(
				ms.filter((m) => !(m < dpadFocusMs)),
				`presses at ${rate}× CPU not under ${dpadFocusMs} ms`
			).toEqual([]);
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
