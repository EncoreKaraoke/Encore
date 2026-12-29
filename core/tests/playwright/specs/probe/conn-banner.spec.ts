// ENC-PROB-201 (S-01; QA-13, AR-25, AR-25a): the connection banner on a real build, previewed (DL-BLD-58), with the
// phone's network cut by Playwright. Timings are read in the page (an offline-event stamp and a MutationObserver on
// the banner), so test-process latency never skews them.
// shortcut: /you is a stand-in (G-29) and /join is G-02 until their switch PRs; the screen-by-screen parts of
// AT-01, AT-02 and AT-04 (Discover, You, Join at 320, parity pairs) land with those screens.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { withTurn } from '../../world/turns';
import { readsOf } from '../../world/live';

const BANNER = '[data-region="conn-banner"]';

/** Stamps the `offline`/`online` events and every change of the banner's text, on the page's own clock. */
async function watch(page: Page) {
	await page.evaluate((sel) => {
		const w = window as unknown as { __s01: { t: number; what: string }[] };
		w.__s01 = [];
		const log = (what: string) => w.__s01.push({ t: performance.now(), what });
		addEventListener('offline', () => log('event:offline'));
		addEventListener('online', () => log('event:online'));
		let last = '';
		new MutationObserver(() => {
			const text = document.querySelector(sel)?.textContent?.trim() ?? '';
			if (text !== last) log((last = text) || 'gone');
		}).observe(document.body, { subtree: true, childList: true, characterData: true });
	}, BANNER);
}
const stamps = (page: Page) =>
	page.evaluate(() => (window as unknown as { __s01: { t: number; what: string }[] }).__s01);
const at = (log: { t: number; what: string }[], what: (s: string) => boolean) => log.find((e) => what(e.what))?.t;
test.describe('previewed', () => {
	test('S-01-AT-05, AT-03 (QA-13): 3 s to show, no second sentence in the line, Connected 2 s, no history', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const { page, worker } = await withTurn(world, 'Ana');
		await page.goto('/you');
		await expect(page.locator('[data-screen="G-29"]')).toBeVisible();
		await page.waitForLoadState('networkidle');
		const entries = await page.evaluate(() => history.length);
		await watch(page);

		await page.context().setOffline(true);
		await expect(page.locator(BANNER)).toContainText('Reconnecting…', { timeout: 6_000 });
		// Ana has a song in the line; lean (#3548), the banner is the word and Try again alone.
		await expect(page.locator(BANNER)).toHaveText(/^\s*Reconnecting…\s*Try again\s*$/);
		let log = await stamps(page);
		const shownIn = at(log, (s) => s.startsWith('Reconnecting'))! - at(log, (s) => s === 'event:offline')!;
		expect(shownIn).toBeGreaterThan(2_900);
		expect(shownIn).toBeLessThan(3_100);

		await page.context().setOffline(false);
		await expect(page.locator(BANNER)).toHaveText('Connected again', { timeout: 10_000 });
		await expect(page.locator(BANNER)).toHaveCount(0, { timeout: 4_000 });
		log = await stamps(page);
		const held = at(log, (s) => s === 'gone')! - at(log, (s) => s === 'Connected again')!;
		expect(held).toBeGreaterThan(1_900);
		expect(held).toBeLessThan(2_100);
		expect(await page.evaluate(() => history.length)).toBe(entries);
		await worker.stop();
	});

	test('#5253: offline and back are read once each from a status region in the page from boot; the plate is none', async ({
		world
	}) => {
		const page = await world.openPhone('Bo');
		await page.goto('/you');
		await expect(page.locator('[data-screen="G-29"]')).toBeVisible();
		await page.waitForLoadState('networkidle');
		const said = await readsOf(page, '[data-region="conn-status"]');

		await page.context().setOffline(true);
		await expect(page.locator(BANNER)).toContainText('Reconnecting…', { timeout: 6_000 });
		await expect(page.locator(`${BANNER}[role], ${BANNER}[aria-live]`)).toHaveCount(0);
		await page.context().setOffline(false);
		await expect(page.locator(BANNER)).toHaveText('Connected again', { timeout: 10_000 });
		await expect(page.locator(BANNER)).toHaveCount(0, { timeout: 4_000 });
		expect(await said()).toEqual(['Reconnecting…', 'Connected again']);
	});

	test('S-01-AT-05: on Join the banner is the same word and Try again', async ({ world, browser }) => {
		const ctx = await browser.newContext({ baseURL: world.baseURL });
		const page = await ctx.newPage();
		await page.goto('/join');
		await expect(page.locator('[data-screen="G-02"]')).toBeVisible();
		await page.waitForLoadState('networkidle');
		await ctx.setOffline(true);
		await expect(page.locator(BANNER)).toHaveText(/^\s*Reconnecting…\s*Try again\s*$/, { timeout: 6_000 });
		await ctx.close();
	});

	test('S-01 §3: one banner offline, on Discover and on a sheet over it (#3330)', async ({ world }) => {
		const { page, worker } = await withTurn(world, 'Ana');
		for (const path of ['/', '/line']) {
			await page.goto(path);
			await page.waitForLoadState('networkidle');
			await page.context().setOffline(true);
			await expect(page.locator(BANNER).first()).toContainText('Reconnecting…', { timeout: 6_000 });
			await expect(page.locator(BANNER), path).toHaveCount(1);
			await page.context().setOffline(false);
			await expect(page.locator(BANNER)).toHaveCount(0, { timeout: 10_000 });
		}
		await worker.stop();
	});

	test('S-01-AT-06, AT-07: Tab reaches Try again first, Enter dials at once; no animation; focus lands on the heading', async ({
		world
	}) => {
		const page = await world.openPhone('Bo');
		await page.addInitScript(() => {
			const Real = WebSocket;
			const w = window as unknown as { __dials: number[] };
			w.__dials = [];
			window.WebSocket = class extends Real {
				constructor(...a: ConstructorParameters<typeof WebSocket>) {
					super(...a);
					w.__dials.push(performance.now());
				}
			} as typeof WebSocket;
		});
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/you');
		await expect(page.locator('[data-screen="G-29"]')).toBeVisible();
		await page.waitForLoadState('networkidle');
		await page.context().setOffline(true);
		const retry = page.locator(BANNER).getByRole('button', { name: 'Try again' });
		await expect(retry).toBeVisible({ timeout: 6_000 });
		await expect(page.locator('[data-region="conn-status"]')).toHaveText('Reconnecting…');
		// AT-07: the banner runs no animation.
		expect(
			await page.evaluate(
				(sel) =>
					document
						.getAnimations()
						.filter((a) => document.querySelector(sel)?.contains((a.effect as KeyframeEffect | null)?.target ?? null))
						.length,
				BANNER
			)
		).toBe(0);

		// AT-06: Try again is the first stop from the top of the page. The page focused its own heading on arrival, and a
		// blur leaves Tab's starting point there, so the start is put at the top of the document first.
		await page.evaluate(() => {
			const start = Object.assign(document.createElement('button'), { textContent: 'start' });
			document.body.prepend(start);
			start.focus();
		});
		await page.keyboard.press('Tab');
		await expect(retry).toBeFocused();
		const before = await page.evaluate(() => (window as unknown as { __dials: number[] }).__dials.length);
		const pressed = await page.evaluate(() => performance.now());
		await page.keyboard.press('Enter');
		await expect
			.poll(() => page.evaluate(() => (window as unknown as { __dials: number[] }).__dials.length))
			.toBe(before + 1);
		const dialled = await page.evaluate(() => (window as unknown as { __dials: number[] }).__dials.at(-1)!);
		expect(dialled - pressed).toBeLessThan(100);
		// S-01 §11: a second tap while that try is pending dials nothing.
		await page.keyboard.press('Enter');
		await page.waitForTimeout(100);
		expect(await page.evaluate(() => (window as unknown as { __dials: number[] }).__dials.length)).toBe(before + 1);

		// S-01 §6: focus on Try again moves to the column's heading when the plate goes.
		await retry.focus();
		await page.context().setOffline(false);
		await expect(page.locator(BANNER)).toHaveText('Connected again', { timeout: 10_000 });
		await expect(page.locator('[data-screen="G-29"] h1')).toBeFocused();
	});

	test('#2981: on Discover at 320, the banner and the waiting line come and go with CLS < 0.01', async ({ world }) => {
		// #5854: the banner floats over the shelves, so it moves nothing.
		test.setTimeout(120_000);
		const { page, worker } = await withTurn(world, 'Ana');
		await page.setViewportSize({ width: 320, height: 640 });
		await page.addInitScript(() => {
			const w = window as unknown as { __cls: number };
			w.__cls = 0;
			new PerformanceObserver((list) => {
				for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[])
					if (!e.hadRecentInput) w.__cls += e.value;
			}).observe({ type: 'layout-shift', buffered: true });
		});
		const cls = () => page.evaluate(() => (window as unknown as { __cls: number }).__cls);
		await page.goto('/');
		await expect(page.locator('[data-region="discover"]')).toBeVisible();
		await page.waitForLoadState('networkidle');
		await page.waitForTimeout(800);
		const settled = await cls();

		await page.context().setOffline(true);
		await expect(page.locator(BANNER)).toContainText('Reconnecting…', { timeout: 6_000 });
		await page.waitForTimeout(800);
		const offline = await cls();
		expect(offline - settled, 'the banner and waiting state coming').toBeLessThan(0.01);

		await page.context().setOffline(false);
		await expect(page.locator(BANNER)).toHaveText('Connected again', { timeout: 10_000 });
		await expect(page.locator(BANNER)).toHaveCount(0, { timeout: 4_000 });
		await page.waitForTimeout(800);
		expect((await cls()) - offline, 'the banner and waiting state going').toBeLessThan(0.01);
		await worker.stop();
	});

	test('#6110: a cold load of Discover at 320 shifts nothing, counted from navigation start', async ({ world }) => {
		test.setTimeout(120_000);
		const { page, worker } = await withTurn(world, 'Ana');
		await page.setViewportSize({ width: 320, height: 640 });
		// Every shift since navigation start, with what moved, so a red names its cause.
		await page.addInitScript(() => {
			const w = window as unknown as { __shifts: { value: number; moved: string[] }[] };
			w.__shifts = [];
			const name = (n: Node | null) =>
				n instanceof Element ? `${n.tagName.toLowerCase()}.${[...n.classList].join('.')}` : String(n?.nodeName);
			new PerformanceObserver((list) => {
				for (const e of list.getEntries() as (PerformanceEntry & {
					value: number;
					hadRecentInput: boolean;
					sources: { node: Node | null }[];
				})[])
					if (!e.hadRecentInput) w.__shifts.push({ value: e.value, moved: e.sources.map((s) => name(s.node)) });
			}).observe({ type: 'layout-shift', buffered: true });
		});
		await page.goto('/');
		await expect(page.locator('[data-region="discover"]')).toBeVisible();
		await page.waitForLoadState('networkidle');
		await page.waitForTimeout(800);
		const shifts = await page.evaluate(
			() => (window as unknown as { __shifts: { value: number; moved: string[] }[] }).__shifts
		);
		const total = shifts.reduce((s, e) => s + e.value, 0);
		expect(total, JSON.stringify(shifts)).toBeLessThan(0.01);
		await worker.stop();
	});

	// The PR's phone frames: S01_SHOTS=<dir> writes them; any other run skips this.
	test('frames: offline in the line, Connected, and Join offline at 390 and 320', async ({ world, browser }) => {
		const dir = process.env.S01_SHOTS;
		test.skip(!dir, 'S01_SHOTS not set');
		test.setTimeout(120_000);
		const { page, worker } = await withTurn(world, 'Ana');
		const join = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		for (const width of [390, 320]) {
			for (const p of [page, join]) await p.setViewportSize({ width, height: 640 });
			await page.goto('/');
			await join.goto('/join');
			await page.waitForLoadState('networkidle');
			await join.waitForLoadState('networkidle');
			await page.context().setOffline(true);
			await join.context().setOffline(true);
			await expect(page.locator(BANNER)).toContainText('Reconnecting…', { timeout: 6_000 });
			await expect(join.locator(BANNER)).toContainText('Reconnecting…', { timeout: 6_000 });
			await page.screenshot({ path: `${dir}/search-offline-${width}.png` });
			await join.screenshot({ path: `${dir}/join-offline-${width}.png` });
			await page.context().setOffline(false);
			await join.context().setOffline(false);
			await expect(page.locator(BANNER)).toHaveText('Connected again', { timeout: 10_000 });
			await page.screenshot({ path: `${dir}/search-connected-${width}.png` });
			await expect(page.locator(BANNER)).toHaveCount(0, { timeout: 4_000 });
		}
		await worker.stop();
	});
});
