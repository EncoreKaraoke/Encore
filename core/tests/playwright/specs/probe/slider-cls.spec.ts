// A SLIDER IS DRAWN WHERE IT ENDS UP (#1404). Bits' `contain` measured the thumb and rail after mount, so the server's
// thumb sat on a 0-100 scale and jumped 10-13px right on hydration (CLS 0.00034 at 390 on /settings). The shared slider
// now draws contain's geometry from `--p` (`ui/slider/slider.svelte`), so a cold load records no shift from a thumb, and
// the thumb still follows its value. Measured on A-09's quality slider (`/admin/profile`), the old /settings/server's
// slider having gone with #2177.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { t } from '$lib/copy/en-admin';

const j = t.admin.jobs;

for (const [w, h] of [
	[390, 844],
	[320, 568]
] as const) {
	test(`a cold /admin/profile load at ${w} shifts no slider thumb`, async ({ world, browser }) => {
		// A worker that splits voices, so the step the thumb moves to is one the profile takes (D-15).
		const up = await startFakeWorker(world, { capabilities: ['fetch:ytdlp', 'stems', 'align'] });
		const ctx = await browser.newContext({ baseURL: world.baseURL, viewport: { width: w, height: h } });
		try {
			await ctx.addInitScript(() => {
				const w = window as unknown as { __thumbShifts: number[] };
				w.__thumbShifts = [];
				new PerformanceObserver((list) => {
					for (const e of list.getEntries() as unknown as { value: number; sources: { node?: Node | null }[] }[])
						if (e.sources.some((s) => (s.node as Element | null)?.matches?.('[data-slot="slider-thumb"]')))
							w.__thumbShifts.push(e.value);
				}).observe({ type: 'layout-shift', buffered: true });
			});
			const page = await ctx.newPage();
			await world.becomeHost(page);
			await page.goto('/admin/profile', { waitUntil: 'networkidle' });
			const thumb = page.getByRole('slider', { name: j.quality.label });
			await expect(thumb).toBeVisible();
			await page.waitForTimeout(1000);
			expect(await page.evaluate(() => (window as unknown as { __thumbShifts: number[] }).__thumbShifts)).toEqual([]);

			// The position follows the value, not a measurement: one step right moves the thumb right.
			const before = (await thumb.boundingBox())!.x;
			await thumb.focus();
			await page.keyboard.press('ArrowRight');
			await expect.poll(async () => (await thumb.boundingBox())!.x).toBeGreaterThan(before);
		} finally {
			await ctx.close();
			await up.stop();
		}
	});
}
