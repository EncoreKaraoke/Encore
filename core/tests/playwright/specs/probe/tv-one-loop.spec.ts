// ENC-TVF-003 (TV-29, TVS-25): the new TV runs exactly one requestAnimationFrame chain. The page's rAF is wrapped
// before any script loads, so every request is counted: never two pending at once, and a screen once settled (its fit
// passes run, 04 §8.1) requests none. shortcut: the §8 base-tier budgets wait for the TV perf harness (#2105).
import { test, expect } from '../../world/fixtures';
import { soundOn } from '../../world/tv-room';

type Raf = { requests: number; pending: number; maxPending: number };

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

test('TV-29: one rAF chain on /tv?ui=next, and none while nothing is registered', async ({ world, browser }) => {
	const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 960, height: 540 } });
	try {
		const tv = await ctx.newPage();
		await tv.addInitScript(soundOn);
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
		await expect(tv.locator('[data-tv-code]')).toHaveAttribute('data-tv-code', world.code);
		// A screen's fit passes (T-01's and T-02's one rAF user, `{ once: true }`, 04 §8.1) run on load and when the faces
		// arrive; once they have, nothing changes, so nothing more is asked for.
		await tv.evaluate(() => document.fonts.ready);
		await tv.waitForTimeout(1_000);
		const settled = await tv.evaluate(() => (window as unknown as { __raf: Raf }).__raf.requests);
		await tv.waitForTimeout(3_000);
		const s = await tv.evaluate(() => (window as unknown as { __raf: Raf }).__raf);
		expect(s.maxPending, 'more than one rAF chain ran at once').toBeLessThanOrEqual(1);
		expect(s.requests - settled, 'an idle screen schedules no frames').toBe(0);
	} finally {
		await ctx.close();
	}
});
