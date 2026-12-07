// ENC-TVX-101 (D-48 `beat-visualizer`, TV-36, TV-65), previewed on a fixture build: with the extra on and Behind the
// lyrics on Visualizer, T-04's band is the extra's canvas, drawn at most 30 times a second off the one frame loop and
// not at all while the page is hidden, and it leaves within a frame of each cause TVS-34a names (T-04-AT-14). Off
// (the default) the band is the still fallback and the extra's chunk is never fetched. Its §8 traces are
// tests/playwright/specs/tv-perf/extras/beat-visualizer.perf.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { openTvRoom, type TvRoom } from '../../world/tv-room';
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

test('T-04-AT-14, on: the canvas draws at most 30 times a second, and not at all while the page is hidden', async ({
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

interface Watch {
	seen?: boolean;
	lastMsg?: number;
	offSent?: number;
	canvasGone?: number;
	/** The last message before the canvas went: the one that took it. */
	msgBefore?: number;
}
/** Draws, plus when the last socket message landed, when `tv:extra-off` went out, and when the live canvas left the
 *  DOM (page clock, ms). */
function watchCanvas() {
	// An init script is sent alone, so countDraws is repeated here, not called.
	const w = window as unknown as Watch & { draws?: number };
	const clear = CanvasRenderingContext2D.prototype.clearRect;
	CanvasRenderingContext2D.prototype.clearRect = function (this: CanvasRenderingContext2D, ...a) {
		w.draws = (w.draws ?? 0) + 1;
		return clear.apply(this, a);
	};
	const send = WebSocket.prototype.send;
	WebSocket.prototype.send = function (this: WebSocket, data) {
		if (typeof data === 'string' && data.includes('"tv:extra-off"')) w.offSent ??= performance.now();
		return send.call(this, data);
	};
	const add = WebSocket.prototype.addEventListener;
	WebSocket.prototype.addEventListener = function (this: WebSocket, type: string, ...rest: never[]) {
		if (type === 'message') add.call(this, 'message', () => (w.lastMsg = performance.now()));
		return (add as (...a: unknown[]) => void).call(this, type, ...rest);
	};
	const desc = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'onmessage')!;
	Object.defineProperty(WebSocket.prototype, 'onmessage', {
		...desc,
		set(this: WebSocket, fn: ((e: MessageEvent) => void) | null) {
			desc.set!.call(this, fn && ((e: MessageEvent) => ((w.lastMsg = performance.now()), fn.call(this, e))));
		}
	});
	new MutationObserver(() => {
		if (document.querySelector('canvas[data-viz="live"]')) return void (w.seen = true);
		if (!w.seen || w.canvasGone !== undefined) return;
		w.canvasGone = performance.now();
		w.msgBefore = w.lastMsg;
	}).observe(document, { subtree: true, childList: true });
}
/** One frame of `ms` on the page's main thread (as extras-auto-off.spec.ts injects it). */
const jank = (page: Page, ms: number) =>
	page.evaluate(
		(ms) =>
			new Promise<void>((done) =>
				requestAnimationFrame(() => {
					const t = performance.now();
					while (performance.now() - t < ms);
					done();
				})
			),
		ms
	);

/** Two 60 Hz frames: "within one frame" of the cause, with the frame it lands in. */
const FRAME_MS = 34;
const ON = { extras: 'beat-visualizer', behind: 'viz' };

// T-04-AT-14 (TVS-34a): each way the visualizer must stop takes the canvas, and its draws, away within a frame of
// its cause (the room's message, or the page's own event).
// Known red, #3566: the canvas stays under a band, a top-mode notice and a hidden page.
const STOPS: [string, (tv: TvRoom) => Promise<unknown>, known?: string][] = [
	['the TV look turning it off', (tv) => tv.load('theo', undefined, { ...ON, behind: 'beat' })],
	['the extra going off', (tv) => tv.load('theo', undefined, { ...ON, extras: 'none' })],
	['a band covering it', (tv) => tv.load('theo', 'T-04/paused', ON), '#3566'],
	['a top-mode notice covering it', (tv) => tv.load('theo', 'T-04/notice', ON), '#3566'],
	['the scene leaving singing', (tv) => tv.load('doors', undefined, ON)],
	['the page going hidden', (tv) => setHidden(tv.page, true), '#3566'],
	['tv:extra-off', (tv) => jank(tv.page, 60)]
];
for (const [why, stop, known] of STOPS)
	test(`T-04-AT-14: the canvas and its draws go within one frame of ${why}`, async ({ browser, world }) => {
		test.fail(!!known, `known red: ${known}`);
		const tv = await openTvRoom(browser, world.baseURL, { at: 'theo', overrides: ON, init: watchCanvas });
		try {
			await expect(tv.page.locator(`${STAGE} canvas[data-viz="live"]`)).toBeVisible();
			// Past the frame guard's settle, so only the injected frame is slow (extras-auto-off.spec.ts).
			await tv.page.waitForTimeout(2_500);
			const from = await tv.page.evaluate(() => performance.now());
			await stop(tv);
			await expect(tv.page.locator(`${STAGE} canvas`)).toHaveCount(0);
			const w = await tv.page.evaluate(() => ({ ...(window as unknown as Watch) }));
			const gone = w.canvasGone ?? NaN;
			// The cause: `tv:extra-off` going out; the page going hidden; else the room's message that carried it.
			const cause = why === 'tv:extra-off' ? (w.offSent ?? NaN) : why.includes('hidden') ? from : (w.msgBefore ?? NaN);
			expect(cause, `${why} came after the test started`).toBeGreaterThanOrEqual(from);
			expect(gone - cause, `ms from ${why} to the canvas gone`).toBeLessThanOrEqual(FRAME_MS);
			expect(await drawsIn(tv.page, 500)).toBe(0);
		} finally {
			await tv.close();
		}
	});

// Off by name (`extras=none`), not by the catalogue's default, so the case holds once the extra graduates (TV-67).
test("T-04-AT-14, off: the still band, no canvas, and the extra's chunk is never fetched", async ({
	browser,
	world
}) => {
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
