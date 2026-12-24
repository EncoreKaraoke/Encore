// T-16 The TV can't reach the box (#2127, screens/tv/T-16 §11): `context.setOffline(true)` between songs shows T-16
// after 3 s and not before; mid-song the room's TV keeps its stage, and a copy shows T-16; the layout and text fit; the
// retry line follows the backoff; nothing is focusable and the copy names neither the app nor the worker; a copy (T-13)
// offline shows it too; the §12.1a row; and back online the server's screen returns. The retry schedule itself is
// tests/unit/lib/tv/offline.test.ts.
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { tvBudget, tvQuality } from '../../world/tv';
import { screenBudget } from '../../world/tv-budgets';
import { openTvRoom } from '../../world/tv-room';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

// #6052 (next-gen tv.md §1): the room's TV keeps Between offline, its header saying Reconnecting, so T-16 between
// songs is a copy's (the board, T-13) or a screen the server shut out.
const BETWEEN_COPY = { at: 'jo', state: 'T-02', overrides: { role: 'board' } } as const;

const focusables = () =>
	document.querySelectorAll(
		'[data-tv-root] :is(a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]))'
	).length;

test('AT-01: between songs, offline shows T-16 at 3 s and not before; mid-song the stage stays', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, BETWEEN_COPY);
	try {
		await expect(tv.root).toHaveAttribute('data-screen', 'T-13');
		const off = Date.now();
		await tv.ctx.setOffline(true);
		await tv.page.waitForTimeout(2_500);
		await expect(tv.root).toHaveAttribute('data-screen', 'T-13');
		await expect(tv.root).toHaveAttribute('data-screen', 'T-16', { timeout: 2_000 });
		const at = Date.now() - off;
		expect(at).toBeGreaterThanOrEqual(2_750);
		expect(at).toBeLessThanOrEqual(3_250 + 500);
		await tv.ctx.setOffline(false);
	} finally {
		await tv.close();
	}
	// The room's TV between songs keeps Between, the header saying Reconnecting (problem-states.spec.ts reads it).
	const room = await openTvRoom(browser, world.baseURL, { at: 'jo', state: 'T-02' });
	try {
		await room.ctx.setOffline(true);
		await expect(room.page.locator('[data-tv-header][data-state="offline"]')).toBeVisible({ timeout: 6_000 });
		await room.page.waitForTimeout(1_000);
		await expect(room.root).toHaveAttribute('data-screen', 'T-02');
		await room.ctx.setOffline(false);
	} finally {
		await room.close();
	}
	// Mid-song (`jo` has a song playing): the stage stays up through the outage, and back online no Connected again
	// band shows, as T-16 never did (#4954 ruling 2).
	const song = await openTvRoom(browser, world.baseURL, { at: 'jo' });
	try {
		const stage = await song.root.getAttribute('data-screen');
		expect(stage).not.toBe('T-16');
		await song.ctx.setOffline(true);
		await song.page.waitForTimeout(5_000);
		await expect(song.root).toHaveAttribute('data-screen', stage!);
		await song.ctx.setOffline(false);
		await expect(song.root).toHaveAttribute('data-connection', 'online', { timeout: 10_000 });
		await song.page.waitForTimeout(500);
		await expect(song.page.locator('[data-band="back"]')).toHaveCount(0);
	} finally {
		await song.close();
	}
	// A copy plays no sound of its own, so mid-song it shows T-16 after the 3 s too (#4954 ruling 1).
	const board = await openTvRoom(browser, world.baseURL, { at: 'jo', overrides: { role: 'board' } });
	try {
		await expect(board.root).toHaveAttribute('data-screen', 'T-13');
		await board.ctx.setOffline(true);
		await expect(board.root).toHaveAttribute('data-screen', 'T-16', { timeout: 6_000 });
		await board.ctx.setOffline(false);
	} finally {
		await board.close();
	}
});

test('AT-02, AT-05, AT-07: layout, text fit, no focusable, the copy check, the §12.1a row', async ({
	world,
	browser
}, testInfo) => {
	const tv = await openTvRoom(browser, world.baseURL, {
		...BETWEEN_COPY,
		at: 'crowd20',
		motion: 'no-preference'
	});
	await watchQuality(tv.page);
	try {
		await tv.ctx.setOffline(true);
		await expect(tv.root).toHaveAttribute('data-screen', 'T-16', { timeout: 6_000 });
		await tv.page.screenshot({ path: testInfo.outputPath('t16-crowd20.png') });
		// The browser logs each reconnect attempt the outage refuses: that is the retry working, not a page error.
		const refused = /WebSocket connection to .* failed: .*ERR_INTERNET_DISCONNECTED/;
		expect((await tvQuality(tv.page)).filter((f) => !refused.test(f))).toEqual([]);
		const left = (await tv.page.locator('[data-offline] .l').boundingBox())!;
		expect(left.x).toBeCloseTo(48, 0);
		expect(Math.abs(left.width - 616)).toBeLessThanOrEqual(1);
		const qr = (await tv.page.locator('[data-offline] [data-size="tv-mid"]').boundingBox())!;
		expect(Math.abs(qr.width - 160)).toBeLessThanOrEqual(1);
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
	const tv = await openTvRoom(browser, world.baseURL, BETWEEN_COPY);
	try {
		await tv.ctx.setOffline(true);
		await expect(tv.root).toHaveAttribute('data-screen', 'T-16', { timeout: 6_000 });
		const line = tv.page.locator('[data-offline] [data-retry-line]');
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

test('#4838: the outage is read once from the screen status line, then once per attempt, never per second', async ({
	world,
	browser
}) => {
	test.setTimeout(60_000);
	const tv = await openTvRoom(browser, world.baseURL, BETWEEN_COPY);
	try {
		const status = tv.page.locator('[data-region="screen-status"]');
		await expect(status).toHaveAttribute('role', 'status');
		await expect(status).toHaveText('');
		// Every text the line holds from here on, in order.
		await status.evaluate((el) => {
			const w = window as unknown as { said: string[] };
			w.said = [];
			new MutationObserver(() => w.said.push(el.textContent ?? '')).observe(el, {
				childList: true,
				characterData: true,
				subtree: true
			});
		});
		await tv.ctx.setOffline(true);
		await expect(tv.root).toHaveAttribute('data-screen', 'T-16', { timeout: 6_000 });
		// The countdown is shown, not read.
		await expect(tv.page.locator('[data-offline] [data-retry-line]')).toHaveAttribute('aria-hidden', 'true');
		await expect(tv.page.locator('[data-offline] [aria-live]')).toHaveCount(0);
		await tv.page.waitForTimeout(10_000);
		const said = (await tv.page.evaluate(() => (window as unknown as { said: string[] }).said)).filter(Boolean);
		expect(said[0]).toMatch(/^Can't reach the box\. Trying again/);
		// After the opening, only "Trying again now..." once per attempt: T-16 shows 3 s in, where AR-25's backoff is at
		// its 4 s then 8 s steps, so at most 3 in 10 s, where a per-second countdown would be about 10.
		expect(
			said.slice(1).every((s) => s === 'Trying again now...'),
			said.join(' | ')
		).toBe(true);
		expect(said.length, said.join(' | ')).toBeLessThanOrEqual(4);
		await tv.ctx.setOffline(false);
		await expect(tv.root).not.toHaveAttribute('data-screen', 'T-16', { timeout: 15_000 });
		await expect(status).toHaveText('');
	} finally {
		await tv.close();
	}
});

test("AT-04, AT-06: back online the server's screen returns; a copy (T-13) offline shows T-16 too", async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, BETWEEN_COPY);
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
	// Between songs, a copy too (mid-song is AT-01's).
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
