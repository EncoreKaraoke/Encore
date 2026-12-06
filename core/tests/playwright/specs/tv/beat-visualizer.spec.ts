// ENC-TVX-101 (D-48 `beat-visualizer`, TV-36, TV-65), previewed on a fixture build: with the extra on and Behind the
// lyrics on Visualizer, T-04's band is the extra's canvas, drawn at most 30 times a second off the one frame loop and
// not at all while the page is hidden. Off (the default) the band is the still fallback and the extra's chunk is
// never fetched. Its §8 traces are tests/playwright/specs/tv-perf/extras/beat-visualizer.perf.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { openTvRoom } from '../../world/tv-room';
import { BUDGETS_ON } from '../../world/budgets';
import { TV_BUDGETS } from '../../world/tv-budgets';

/** 04 §8 (TV-36): the visualizer's draws a second. */
const MAX_FPS = TV_BUDGETS.visualizer.maxFps;

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

const STAGE = '[data-ui="enc-tv"][data-screen="T-04"]';

/** Counts the visualizer's draws: each one starts by clearing its canvas. */
function countDraws() {
	const clear = CanvasRenderingContext2D.prototype.clearRect;
	CanvasRenderingContext2D.prototype.clearRect = function (this: CanvasRenderingContext2D, ...a) {
		const w = window as unknown as { draws?: number };
		w.draws = (w.draws ?? 0) + 1;
		return clear.apply(this, a);
	};
}
const draws = (page: Page) => page.evaluate(() => (window as unknown as { draws?: number }).draws ?? 0);
const drawsIn = async (page: Page, ms: number) => {
	const from = await draws(page);
	await page.waitForTimeout(ms);
	return (await draws(page)) - from;
};
/** The page goes hidden or visible as a TV's browser would tell it (TV-43's lifecycle reads these). */
const setHidden = (page: Page, hidden: boolean) =>
	page.evaluate((hidden) => {
		Object.defineProperty(document, 'visibilityState', {
			configurable: true,
			get: () => (hidden ? 'hidden' : 'visible')
		});
		Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
		document.dispatchEvent(new Event('visibilitychange'));
	}, hidden);

test('on: the canvas draws at most 30 times a second, and not at all while the page is hidden', async ({
	browser,
	world
}) => {
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'theo',
		overrides: { extras: 'beat-visualizer', behind: 'viz' },
		init: countDraws
	});
	try {
		await expect(tv.page.locator(`${STAGE} canvas[data-viz="live"]`)).toBeVisible();
		const shown = await drawsIn(tv.page, 2_000);
		// MAX_FPS a second, with a frame of slack for where the two-second window falls.
		expect(shown).toBeGreaterThan(MAX_FPS);
		if (BUDGETS_ON) expect(shown).toBeLessThanOrEqual(MAX_FPS * 2 + 2);
		await setHidden(tv.page, true);
		await tv.page.waitForTimeout(100);
		expect(await drawsIn(tv.page, 1_000)).toBe(0);
		await setHidden(tv.page, false);
		await expect.poll(() => drawsIn(tv.page, 500)).toBeGreaterThan(0);
	} finally {
		await tv.close();
	}
});

// Off by name (`extras=none`), not by the catalogue's default, so the case holds once the extra graduates (TV-67).
test("off: the still band, and the extra's chunk is never fetched", async ({ browser, world }) => {
	const manifest = JSON.parse(
		readFileSync(join(process.cwd(), '.svelte-kit/output/client/.vite/manifest.json'), 'utf8')
	) as Record<string, { file: string }>;
	const chunk = `/${manifest['src/lib/tv/extras/beat-visualizer/VizCanvas.svelte']!.file}`;
	const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', overrides: { behind: 'viz', extras: 'none' } });
	try {
		await expect(tv.page.locator(`${STAGE} [data-viz="still"]`)).toBeVisible();
		await expect(tv.page.locator(`${STAGE} canvas`)).toHaveCount(0);
		const fetched = await tv.page.evaluate(() =>
			performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname)
		);
		expect(fetched).not.toContain(chunk);
	} finally {
		await tv.close();
	}
});
