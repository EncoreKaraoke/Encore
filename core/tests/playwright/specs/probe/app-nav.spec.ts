// ENC-NOW-119 (G-19; C-NOW-03, C-NOW-05, AR-33), ENC-NGSH-001: the phone's tabs Room · Search · You on a real build,
// previewed (DL-BLD-58).
// shortcut: /playlists and /you are stand-ins (G-12, G-29); the keyboard hide is tested on Search (G-06), whose field
// takes focus on arrival. The wide rail is phase 5: AT-06's rail, AT-08 and AT-09 land with it. AT-04's parity pairs (pairs.ts) run
// once the switch PRs serve these routes unpreviewed.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

const NAV = 'nav[aria-label="Main"]';
const BAR = '[data-region="nowbar"]';
const tab = (page: Page, name: string) => page.locator(NAV).getByRole('link', { name, exact: true });

test.describe('previewed', () => {
	test('G-19-AT-01, AT-02 (phone): three tabs in view, each ≥ 48 × 48, no sideways scroll, "Search" on one line', async ({
		world
	}) => {
		test.setTimeout(120_000);
		const page = await world.openPhone('Ana');
		for (const width of [320, 390])
			for (const path of ['/', '/playlists', '/you']) {
				await page.setViewportSize({ width, height: 700 });
				await page.goto(path);
				await expect(page.locator(NAV)).toBeVisible();
				const at = `${path} p${width}`;
				const vw = await page.evaluate(() => document.documentElement.clientWidth);
				for (const name of ['Room', 'Search', 'You']) {
					const box = (await tab(page, name).boundingBox())!;
					expect(box.width, `${at} ${name} width`).toBeGreaterThanOrEqual(48);
					expect(box.height, `${at} ${name} height`).toBeGreaterThanOrEqual(48);
					expect(box.x, at).toBeGreaterThanOrEqual(0);
					expect(box.x + box.width, at).toBeLessThanOrEqual(vw + 0.5);
				}
				expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), at).toBe(true);
				// One line box for the label: the word is never split or clipped.
				const lines = await tab(page, 'Search')
					.locator('span')
					.evaluate((s) => {
						const r = document.createRange();
						r.selectNodeContents(s);
						return {
							tops: new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size,
							clipped: s.scrollWidth > s.clientWidth
						};
					});
				expect(lines, at).toEqual({ tops: 1, clipped: false });
			}
	});

	test('G-19-AT-03, AT-05: tabs push entries; from the drawer, You replaces it so Back skips /line; the lit place', async ({
		world
	}) => {
		const page = await world.openPhone('Bo');
		await page.goto('/');
		await expect(tab(page, 'Room')).toHaveAttribute('aria-current', 'page');
		await tab(page, 'Search').click();
		await expect(page).toHaveURL(/\/search$/);
		await expect(tab(page, 'Search')).toHaveAttribute('aria-current', 'page');
		// A tab lands focus on the page's heading, so Search's field doesn't hide the bar.
		await expect(page.locator(NAV)).toBeVisible();
		await tab(page, 'You').click();
		await expect(page).toHaveURL(/\/you$/);
		await expect(tab(page, 'You')).toHaveAttribute('aria-current', 'page');
		await expect(page.locator(`${NAV} [aria-current]`)).toHaveCount(1);
		// The current place again: nothing happens, no entry.
		const entries = await page.evaluate(() => history.length);
		await tab(page, 'You').click();
		expect(await page.evaluate(() => history.length)).toBe(entries);
		await page.goBack();
		await expect(page).toHaveURL(/\/search$/);
		await page.goBack();
		await expect(page).toHaveURL(/:\d+\/$/);
		await page.goForward();
		await expect(page).toHaveURL(/\/search$/);

		// The drawer over Room: the lit place is still Room (AT-05), and You replaces the drawer.
		await page.goto('/');
		await page.locator('[data-region="nowbar"] .handle').click();
		await expect(page).toHaveURL(/\/(now|line)$/);
		await expect(tab(page, 'Room')).toHaveAttribute('aria-current', 'page');
		// The drawer covers the bar on a phone (G-19 §5), so the tap goes to the link itself.
		await tab(page, 'You').evaluate((a: HTMLElement) => a.click());
		await expect(page).toHaveURL(/\/you$/);
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await page.goBack();
		await expect(page).toHaveURL(/:\d+\/$/);
	});

	test('G-19-AT-06, AT-10: the search field hides the bar at p390, instantly under reduced motion; AT-07 keyboard', async ({
		world
	}) => {
		const page = await world.openPhone('Cy');
		await page.setViewportSize({ width: 390, height: 700 });
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/search');
		const field = page.getByRole('searchbox', { name: 'Song or artist' });
		// Search's field takes focus on arrival, so the bar starts hidden; away from it, the bar is back.
		await expect(field).toBeFocused();
		await expect(page.locator(NAV)).toBeHidden();
		await field.blur();
		await expect(page.locator(NAV)).toBeVisible();
		await field.focus();
		// AT-10: no transition runs on the nav while it hides.
		expect(
			await page.evaluate(
				(sel) =>
					document.getAnimations().filter((a) =>
						document
							.querySelector(sel)
							?.closest('[data-region="nowbar"]')
							?.contains((a.effect as KeyframeEffect | null)?.target ?? null)
					).length,
				NAV
			)
		).toBe(0);
		await expect(page.locator(NAV)).toBeHidden();
		expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--dock-h'))).toBe(
			'0rem'
		);
		await field.blur();
		await expect(page.locator(NAV)).toBeVisible();

		// AT-07: Tab walks Room, Search, You in order; Enter on You lands focus on its heading.
		await tab(page, 'Room').focus();
		await page.keyboard.press('Tab');
		await expect(tab(page, 'Search')).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(tab(page, 'You')).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL(/\/you$/);
		await expect(page.getByRole('heading', { level: 1, name: 'You' })).toBeFocused();
	});

	test('G-19-AT-07: from the pill, Tab reaches Room, Search, You in order', async ({ world }) => {
		const page = await world.openPhone('Cy');
		await page.setViewportSize({ width: 390, height: 760 });
		await page.goto('/playlists');
		await expect(page.locator(`${BAR} .open`)).toBeVisible();
		// The pill's last control, whichever it offers now (G-18): the next stop is the first place.
		await page.evaluate((bar) => {
			const nav = document.querySelector('nav[aria-label="Main"]');
			const inPill = [...document.querySelectorAll<HTMLElement>(`${bar} a[href], ${bar} button`)].filter(
				(el) => !nav?.contains(el) && el.offsetParent !== null
			);
			inPill.at(-1)?.focus();
		}, BAR);
		await page.keyboard.press('Tab');
		await expect(tab(page, 'Room')).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(tab(page, 'Search')).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(tab(page, 'You')).toBeFocused();
	});

	test('G-19-AT-06: no Main nav on a (moment) page', async ({ world, browser }) => {
		const ctx = await browser.newContext({ baseURL: world.baseURL });
		const page = await ctx.newPage();
		await page.goto('/join');
		await expect(page.locator('[data-screen="G-02"]')).toBeVisible();
		await expect(page.locator(NAV)).toHaveCount(0);
		await ctx.close();
	});

	// The PR's frames and GIF: NAV_SHOTS=<dir> writes them; any other run skips this.
	test('frames and motion: each place at 390 and 320, and a GIF of the tabs and the keyboard hide', async ({
		world,
		browser
	}) => {
		const dir = process.env.NAV_SHOTS;
		test.skip(!dir, 'NAV_SHOTS not set');
		test.setTimeout(120_000);
		const page = await world.openPhone('Dee');
		for (const width of [390, 320]) {
			await page.setViewportSize({ width, height: 640 });
			for (const [path, name] of [
				['/', 'room'],
				['/playlists', 'playlists'],
				['/you', 'you']
			]) {
				await page.goto(path);
				await expect(page.locator(NAV)).toBeVisible();
				await page.screenshot({ path: `${dir}/${name}-${width}.png` });
			}
		}
		const ctx = await browser.newContext({
			baseURL: world.baseURL,
			viewport: { width: 390, height: 640 },
			recordVideo: { dir: dir!, size: { width: 390, height: 640 } }
		});
		const rec = await ctx.newPage();
		await world.joinAs(rec, 'Eve');
		await rec.goto('/');
		await expect(rec.locator(NAV)).toBeVisible();
		await rec.waitForTimeout(600);
		await tab(rec, 'Search').click();
		await rec.waitForTimeout(700);
		await tab(rec, 'You').click();
		await rec.waitForTimeout(700);
		// Back twice, to Room.
		await rec.goBack();
		await rec.waitForTimeout(600);
		await rec.goBack();
		await expect(rec).toHaveURL(/:\d+\/$/);
		await rec.waitForTimeout(600);
		// The door opens Search, whose field takes focus: the bar hides; away from the field it is back.
		await rec.locator('[data-region="discover"] a.door').click();
		await rec.waitForTimeout(800);
		await rec.getByRole('searchbox', { name: 'Song or artist' }).blur();
		await rec.waitForTimeout(900);
		const video = rec.video()!;
		await ctx.close();
		await video.saveAs(`${dir}/nav.webm`);
	});
});
