// ENC-TVX-002 (D-48, TV-66, AR-48), previewed on a fixture build: with an extra on, one 60 ms frame turns it off
// within one window, and the screen says so with the numbers it measured (`tv:extra-off`). It shows nothing for it: no
// toast, band or notice. With every extra off, no frame is sent. The admin's row is tests/playwright/specs/probe/tv-extras.spec.ts.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

/** Every `tv:extra-off` the page sends, recorded as it goes out (the socket opens before a test could listen). */
function recordSent() {
	const send = WebSocket.prototype.send;
	WebSocket.prototype.send = function (this: WebSocket, data) {
		if (typeof data === 'string' && data.includes('"tv:extra-off"'))
			((window as unknown as { extraOff?: string[] }).extraOff ??= []).push(data);
		return send.call(this, data);
	};
}
const sentOf = (page: Page) =>
	page.evaluate(() =>
		((window as unknown as { extraOff?: string[] }).extraOff ?? []).map((s) => JSON.parse(s) as Record<string, unknown>)
	);

/** One frame of `ms` on the page's main thread, the way a decode or a GC would block it. */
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

test('a 60 ms frame with an extra on turns it off within one window: the frame carries the numbers, the TV shows nothing new', async ({
	browser,
	world
}) => {
	// Paused, so the stage's own text holds still while it is read.
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'theo',
		state: 'T-04/paused',
		overrides: { extras: 'beat-visualizer' },
		init: recordSent
	});
	try {
		// Past the guard's settle (SETTLE_MS): the page's own load is not an extra's frame cost.
		await tv.page.waitForTimeout(2_500);
		expect(await sentOf(tv.page)).toEqual([]);
		const before = await tv.page.locator('body').innerText();
		// The paused stage's own band (T-06 "Paused by") is the only one, before and after.
		const band = tv.page.locator('[role="status"][data-band]');
		const bands = await band.evaluateAll((els) => els.map((e) => e.getAttribute('data-band')));
		await jank(tv.page, 60);
		await expect.poll(async () => (await sentOf(tv.page)).length).toBe(1);
		const [sent] = await sentOf(tv.page);
		expect(sent).toMatchObject({ type: 'tv:extra-off', key: 'beat-visualizer', reason: 'long-frames' });
		expect(sent!.longFrames).toBeGreaterThanOrEqual(1);
		expect(Number.isFinite(sent!.medianFps)).toBe(true);
		// No toast, band or notice: the screen's words are what they were.
		expect(await tv.page.locator('body').innerText()).toBe(before);
		expect(await band.evaluateAll((els) => els.map((e) => e.getAttribute('data-band')))).toEqual(bands);
		// Once off it is off for the session: a second slow frame sends nothing more.
		await jank(tv.page, 60);
		await tv.page.waitForTimeout(300);
		expect(await sentOf(tv.page)).toHaveLength(1);
	} finally {
		await tv.close();
	}
});

test('with every extra off, no window is kept and no frame is sent', async ({ browser, world }) => {
	const tv = await openTvRoom(browser, world.baseURL, {
		at: 'theo',
		state: 'T-04/paused',
		overrides: { extras: 'none' },
		init: recordSent
	});
	try {
		await tv.page.waitForTimeout(2_500);
		await jank(tv.page, 80);
		await tv.page.waitForTimeout(500);
		expect(await sentOf(tv.page)).toEqual([]);
	} finally {
		await tv.close();
	}
});
