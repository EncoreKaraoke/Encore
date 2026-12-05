// T-16 The TV can't reach the box (#2127, screens/tv/T-16 §11): `context.setOffline(true)` between songs shows T-16
// after 3 s and not before; mid-song the stage stays; the layout and text fit at 1.0 and 1.3; the retry line follows
// the backoff; nothing is focusable and the copy names neither the app nor the worker; a copy (T-13) offline shows it
// too; the §12.1a row; and back online the server's screen returns. The retry schedule itself is
// tests/unit/lib/tv/offline.test.ts.
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { tvBudget, tvQuality, TV_SCALES } from '../../world/tv';
import { screenBudget } from '../../world/tv-budgets';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

const focusables = () =>
	document.querySelectorAll(
		'[data-tv-root] :is(a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]))'
	).length;

test('AT-01: between songs, offline shows T-16 at 3 s and not before; mid-song the stage stays', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'jo', state: 'T-02' });
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-02');
		const off = Date.now();
		await tv.ctx.setOffline(true);
		await tv.page.waitForTimeout(2_500);
		await expect(tv.root).toHaveAttribute('data-screen', 'T-02');
		await expect(tv.root).toHaveAttribute('data-screen', 'T-16', { timeout: 2_000 });
		const at = Date.now() - off;
		expect(at).toBeGreaterThanOrEqual(2_750);
		expect(at).toBeLessThanOrEqual(3_250 + 500);
		await tv.ctx.setOffline(false);
	} finally {
		await tv.close();
	}
	// Mid-song (`jo` has a song playing): the stage stays up through the outage.
	const song = await openTvRoom(browser, world.baseURL, { at: 'jo' });
	try {
		const stage = await song.root.getAttribute('data-screen');
		expect(stage).not.toBe('T-16');
		await song.ctx.setOffline(true);
		await song.page.waitForTimeout(5_000);
		await expect(song.root).toHaveAttribute('data-screen', stage!);
	} finally {
		await song.close();
	}
});

for (const scale of TV_SCALES)
	test(`AT-02, AT-05, AT-07 at ×${scale}: layout, text fit, no focusable, the copy check, the §12.1a row`, async ({
		world,
		browser
	}, testInfo) => {
		const tv = await openTvRoom(browser, world.baseURL, {
			at: 'crowd20',
			state: 'T-02',
			scale,
			motion: 'no-preference'
		});
		await watchQuality(tv.page);
		try {
			await tv.ctx.setOffline(true);
			await expect(tv.root).toHaveAttribute('data-screen', 'T-16', { timeout: 6_000 });
			await tv.page.screenshot({ path: testInfo.outputPath(`t16-crowd20-x${scale}.png`) });
			// The browser logs each reconnect attempt the outage refuses: that is the retry working, not a page error.
			const refused = /WebSocket connection to .* failed: .*ERR_INTERNET_DISCONNECTED/;
			expect((await tvQuality(tv.page)).filter((f) => !refused.test(f))).toEqual([]);
			if (scale === 1) {
				const left = (await tv.page.locator('[data-offline] .l').boundingBox())!;
				expect(left.x).toBeCloseTo(48, 0);
				expect(Math.abs(left.width - 616)).toBeLessThanOrEqual(1);
				const qr = (await tv.page.locator('[data-offline] [data-size="tv-mid"]').boundingBox())!;
				expect(Math.abs(qr.width - 160)).toBeLessThanOrEqual(1);
			}
			expect(await tv.page.evaluate(focusables)).toBe(0);
			const text = (await tv.page.locator('[data-tv-root]').textContent()) ?? '';
			expect(text).not.toMatch(/encore(?!\.local)/i);
			expect(text.toLowerCase()).not.toContain('worker');
			// §8: DOM ≤ 100, layers ≤ 2, the spinner the one running animation, transform only.
			// Last: tvBudget's CDP session, once detached, clears Chromium's offline emulation (the page hears `online`
			// and gets back in), so it samples T-16 after every other check here.
			await expect(tv.root).toHaveAttribute('data-screen', 'T-16');
			expect(await tvBudget(tv.page, { ...screenBudget('T-16'), sampleMs: 400 })).toEqual([]);
			await tv.ctx.setOffline(false);
		} finally {
			await tv.close();
		}
	});

test('AT-03: the retry line counts down to the next attempt, or says it is trying now', async ({ world, browser }) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'jo', state: 'T-02' });
	try {
		await tv.ctx.setOffline(true);
		await expect(tv.root).toHaveAttribute('data-screen', 'T-16', { timeout: 6_000 });
		const line = tv.page.locator('[data-offline] .retry [aria-live]');
		await expect(line).toHaveText(/^(Trying again in [1-9]\d* s|Trying again now\.\.\.)$/);
		// The backoff reaches its 8 s step: the countdown shows it (8 s ± 20 % is at most 10 s).
		await expect(line).toHaveText(/^Trying again in ([6-9]|10) s$/, { timeout: 20_000 });
		const first = await line.textContent();
		await expect(line).not.toHaveText(first!, { timeout: 2_500 });
		await tv.ctx.setOffline(false);
	} finally {
		await tv.close();
	}
});

test("AT-04, AT-06: back online the server's screen returns; a copy (T-13) offline shows T-16 too", async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'jo', state: 'T-02' });
	try {
		await tv.ctx.setOffline(true);
		await expect(tv.root).toHaveAttribute('data-screen', 'T-16', { timeout: 6_000 });
		await tv.ctx.setOffline(false);
		// The window's `online` asks again at once (AR-25), and the snapshot puts the room's screen back.
		await expect(tv.root).toHaveAttribute('data-connection', 'online', { timeout: 10_000 });
		await expect(tv.root).not.toHaveAttribute('data-screen', 'T-16', { timeout: 1_000 });
	} finally {
		await tv.close();
	}
	// Between songs: mid-song every screen keeps its stage (TVS-06 order 1), a copy too.
	const board = await openTvRoom(browser, world.baseURL, { at: 'jo', state: 'T-02', overrides: { role: 'board' } });
	try {
		await expect(board.root).toHaveAttribute('data-screen', 'T-13');
		await board.ctx.setOffline(true);
		await expect(board.root).toHaveAttribute('data-screen', 'T-16', { timeout: 6_000 });
		await board.ctx.setOffline(false);
	} finally {
		await board.close();
	}
});
