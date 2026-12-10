// ENC-RECAP-133 (G-33 Your nights; D-35, C-SET-01): /you/nights on a real build, previewed (DL-BLD-58). A fresh room
// has no ended nights, so the list states answer `GET /api/me/nights` from the spec's three-night fixture through a
// route; the empty state and Keep my nights' save go to the real D-35 routes.
// shortcut: AT-04's parity pair runs once G-29's switch PR serves /you unpreviewed; AT-03's night is G-34's (#2031),
// so its history check stops at the list.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { toast } from '../../world/toast';
import { en } from '$lib/copy/en';
import type { MeNights } from '$lib/contract/nights';
import { quality, watchQuality } from '../../../parity/quality';

const n = en.you.nights;
const G33 = '[data-screen="G-33"]';
const keep = (page: Page) => page.locator(G33).getByRole('switch', { name: n.keepLabel });
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`g33-${name}.png`) });

const song = (id: string, title: string, artist: string) => ({
	id,
	title,
	artist,
	durationSec: 200,
	state: 'ready' as const,
	duet: false,
	hasGuide: true,
	signColour: 'pink' as const
});
// party.js's three past nights for Sam (the prototype's `#nights`).
const NIGHTS: MeNights = {
	keep: true,
	count: 3,
	nights: [
		{
			id: 'n3',
			date: 'Sat 14 Nov',
			place: "Priya's flat",
			songCount: 3,
			cheers: 21,
			cheersUnit: 'people',
			bestSongId: 'valerie',
			bestSong: song('valerie', 'Valerie', 'Amy Winehouse')
		},
		{
			id: 'n2',
			date: 'Fri 30 Oct',
			place: 'The Lantern',
			songCount: 1,
			cheers: 8,
			cheersUnit: 'people',
			bestSongId: 'jolene',
			bestSong: song('jolene', 'Jolene', 'Dolly Parton')
		},
		{
			id: 'n1',
			date: 'Sat 3 Oct',
			place: '',
			songCount: 2,
			cheers: 12,
			cheersUnit: 'people',
			bestSongId: 'wannabe',
			bestSong: song('wannabe', 'Wannabe', 'Spice Girls')
		}
	]
};
const withNights = (page: Page, body: MeNights = NIGHTS) =>
	page.route('**/api/me/nights?*', (r) =>
		r.request().method() === 'GET'
			? r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, data: body }) })
			: r.continue()
	);

test.describe('previewed', () => {
	test('G-33-AT-01, AT-02: three nights; Keep in view at 320 × 130 %; quality() at four widths × 100 and 130 %', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await watchQuality(page);
		await withNights(page);
		for (const [width, height] of [
			[320, 640],
			[390, 844],
			[768, 1024],
			[1280, 800]
		] as const)
			for (const text of [false, true]) {
				await page.setViewportSize({ width, height });
				await page.goto('/you/nights');
				await expect(page.locator(`${G33} [data-night]`)).toHaveCount(3);
				await page.evaluate((big) => {
					if (big) document.documentElement.dataset.text = '130';
					else delete document.documentElement.dataset.text;
				}, text);
				if (width === 320 && text) {
					const sw = (await keep(page).locator('.tgl').boundingBox())!;
					const bar = (await page.locator('[data-region="nowbar"]').boundingBox())!;
					expect(sw.y + sw.height).toBeLessThanOrEqual(bar.y);
					await shot(page, 'p320-t130');
				}
				if (width === 390 && !text) await shot(page, 'p390');
				if (width === 768 && !text) await shot(page, 't768');
				const opts = width >= 1024 ? { encoreAllowed: ['Encore'] } : {};
				expect(await quality(page, opts), `${width} at ${text ? 130 : 100} %`).toEqual([]);
			}
		// The rows, newest first; a night whose room is gone says "a party".
		const rows = page.locator(`${G33} [data-night]`);
		await expect(rows.nth(0)).toContainText('Sat 14 Nov');
		// A DotLine: the dots are CSS, so the items are read one by one.
		await expect(rows.nth(0).locator('small .it')).toHaveText(["Priya's flat", '3 songs', '21 cheers']);
		await expect(rows.nth(1).locator('small .it')).toHaveText(['The Lantern', '1 song', '8 cheers']);
		await expect(rows.nth(2).locator('small .it')).toHaveText([n.placeUnknown, '2 songs', '12 cheers']);
	});

	test('G-33-AT-05: no nights yet, and Keep off: the empty block says which', async ({ world }) => {
		const page = await world.openPhone('Sam');
		// A fresh singer: the real D-35 answer, no nights.
		await page.goto('/you/nights');
		const empty = page.locator(`${G33} [data-region="nights-empty"]`);
		await expect(empty).toContainText(n.emptyTitle);
		await expect(empty).not.toContainText(n.emptyOff);
		await shot(page, 'empty');
		// Keep off, through the real PUT: no rows, and the empty block says how to turn it on.
		await keep(page).click();
		await expect(keep(page)).toHaveAttribute('aria-checked', 'false');
		await expect(empty).toContainText(n.emptyOff);
		await page.reload();
		await expect(keep(page)).toHaveAttribute('aria-checked', 'false');
		await expect(page.locator(`${G33} [data-night]`)).toHaveCount(0);
		await expect(empty).toContainText(n.emptyOff);
	});

	test("G-33-AT-03, AT-06: You → Your nights → Back → You; a failed save rolls the switch back with Couldn't save", async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await withNights(page);
		await page.goto('/you');
		// Hydrated (G-29 focuses its heading on mount): a tap before it is a full load, so Back has no /you to go back
		// to and replaces this entry, leaving Forward nothing (#4092's race, as keep-me.spec.ts).
		await expect(page.locator('[data-screen="G-29"] h1')).toBeFocused({ timeout: 15_000 });
		await page
			.locator('[data-screen="G-29"]')
			.getByRole('link', { name: new RegExp(en.you.home.nights) })
			.click();
		await expect(page).toHaveURL(/\/you\/nights$/);
		await expect(page.locator(`${G33} h1`)).toBeFocused();
		await page.locator(G33).getByRole('button', { name: en.nav.back }).click();
		await expect(page).toHaveURL(/\/you$/);
		await page.goForward();
		await expect(page).toHaveURL(/\/you\/nights$/);
		await page.route('**/api/me/nights/keep', (r) =>
			r.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"code":"internal"}' })
		);
		await keep(page).click();
		await expect(keep(page)).toHaveAttribute('aria-checked', 'true');
		await expect(keep(page)).toContainText(en.state.couldntSave);
	});

	test('G-33-AT-07, AT-08, AT-09: Tab from Back to Keep and each night; offline Keep waits; no animation under reduced motion', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await withNights(page);
		await page.goto('/you/nights');
		await expect(page.locator(`${G33} [data-night]`)).toHaveCount(3);
		await page.keyboard.press('Shift+Tab');
		await expect(page.locator(G33).getByRole('button', { name: en.nav.back })).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(keep(page)).toBeFocused();
		await page.keyboard.press('Space');
		await expect(keep(page)).toHaveAttribute('aria-checked', 'false');
		// Keep on's save is held, so the Tabs below land while it is on the way: the list must follow the switch at
		// once (#4431). A loaded nightly found that race only now and then (#4527).
		await page.route('**/api/me/nights/keep', async (r) => {
			await new Promise((done) => setTimeout(done, 500));
			await r.continue();
		});
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((x) => x.playState === 'running' && Number(x.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
		await page.keyboard.press('Space');
		await expect(keep(page)).toHaveAttribute('aria-checked', 'true');
		for (const id of ['n3', 'n2', 'n1']) {
			await page.keyboard.press('Tab');
			await expect(page.locator(`${G33} [data-night="${id}"]`)).toBeFocused();
		}
		await expect(keep(page)).not.toHaveAttribute('aria-busy', 'true');
		await page.context().setOffline(true);
		await expect(page.locator('[data-region="conn-banner"]')).toContainText(en.nowbar.reconnecting, {
			timeout: 15_000
		});
		await expect(keep(page)).toBeDisabled();
		await expect(keep(page)).toHaveAccessibleDescription(en.state.conn.wait);
		// §5: G-34 can't load offline, so a row's tap says why and stays, never silent, never S-02 (#5365).
		await page.locator(`${G33} [data-night="n2"]`).click();
		await expect(toast(page).getByText(en.state.conn.tapToast)).toBeVisible();
		await expect(page).toHaveURL(/\/you\/nights$/);
		await expect(page.locator(`${G33} [data-night]`)).toHaveCount(3);
		await shot(page, 'offline-tap');
		// A modifier-click is the browser's own (a new tab), offline too (the #5394 review, nit 4).
		const tab = page.context().waitForEvent('page');
		await page.locator(`${G33} [data-night="n2"]`).click({ modifiers: ['ControlOrMeta'] });
		await (await tab).close();
		await expect(page).toHaveURL(/\/you\/nights$/);
		await page.context().setOffline(false);
	});

	test('G-33 §5: a failed first read is the error line; Try again reads it again, focus on the heading (#5367)', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		let fail = true;
		await page.route('**/api/me/nights?*', (r) =>
			fail
				? r.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"code":"internal"}' })
				: r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, data: NIGHTS }) })
		);
		await page.goto('/you/nights');
		const alert = page.locator(G33).getByRole('alert');
		await expect(alert).toContainText(en.state.someDidntLoad);
		// A second failure draws a new alert, so a screen reader announces it again (the #5394 review, nit 3).
		await alert.evaluate((el) => ((el as HTMLElement & { first?: boolean }).first = true));
		await alert.getByRole('button', { name: en.state.tryAgain }).click();
		await expect.poll(() => alert.evaluate((el) => !!(el as HTMLElement & { first?: boolean }).first)).toBe(false);
		await expect(alert).toContainText(en.state.someDidntLoad);
		fail = false;
		await alert.getByRole('button', { name: en.state.tryAgain }).click();
		await expect(page.locator(`${G33} [data-night]`)).toHaveCount(3);
		await expect(page.locator(`${G33} h1`)).toBeFocused();
	});
});
