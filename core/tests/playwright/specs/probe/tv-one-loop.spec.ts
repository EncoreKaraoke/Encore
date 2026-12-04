// ENC-TVF-003 (TV-29, TVS-25): the new TV runs exactly one requestAnimationFrame chain. The page's rAF is wrapped
// before any script loads, so every request is counted: never two pending at once, and an idle screen (T-01's 0 rAF
// users, 04 §8.1) requests none. shortcut: the §8 base-tier budgets wait for the TV perf harness (#2105).
import { test, expect } from '../../world/fixtures';

type Raf = { requests: number; pending: number; maxPending: number };

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

test('TV-29: one rAF chain on /tv?ui=next, and none while nothing is registered', async ({ world, browser }) => {
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 960, height: 540 } });
	try {
		const tv = await ctx.newPage();
		await tv.addInitScript(() => {
			const raf = window.requestAnimationFrame.bind(window);
			const caf = window.cancelAnimationFrame.bind(window);
			const live = new Set<number>();
			const s: Raf = { requests: 0, pending: 0, maxPending: 0 };
			(window as unknown as { __raf: Raf }).__raf = s;
			window.requestAnimationFrame = (cb) => {
				const id = raf((t) => {
					live.delete(id);
					s.pending = live.size;
					cb(t);
				});
				live.add(id);
				s.requests++;
				s.pending = live.size;
				s.maxPending = Math.max(s.maxPending, live.size);
				return id;
			};
			window.cancelAnimationFrame = (id) => {
				live.delete(id);
				s.pending = live.size;
				caf(id);
			};
		});
		await tv.goto('/tv?ui=next');
		await expect(tv.locator('[data-ui="enc-tv"]')).toHaveAttribute('data-connection', 'online');
		await expect(tv.locator('[data-tv-code]')).toHaveText(world.code);
		await tv.waitForTimeout(3_000);
		const s = await tv.evaluate(() => (window as unknown as { __raf: Raf }).__raf);
		expect(s.maxPending, 'more than one rAF chain ran at once').toBeLessThanOrEqual(1);
		// shortcut: no T- screen registers a frame callback yet, so the idle root requests none; this becomes "≤ the
		// screen's §8.1 rAF users, in one chain" as the screens land.
		expect(s.requests, 'an idle screen schedules no frames').toBe(0);
	} finally {
		await ctx.close();
	}
});
