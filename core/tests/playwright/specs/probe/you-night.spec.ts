// ENC-RECAP-134 (G-34 Your night; D-35, D-17, AR-28): /you/nights/[id] on a real build, previewed (DL-BLD-58). A fresh
// room has no ended night, so a past night is reached from Your nights, whose list and recap answer the spec's
// October night through routes (the page reads them in the phone on a visit). Tonight and the 404 are the real D-35
// routes.
// shortcut: AT-04's parity pairs run once G-29's switch PR serves /you unpreviewed; AT-03's S-07 leg is S-07's own.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { toast } from '../../world/toast';
import { en } from '$lib/copy/en';
import type { MeNights, NightRecap } from '$lib/contract/nights';
import { quality, watchQuality } from '../../../parity/quality';

const n = en.you.night;
const G34 = '[data-screen="G-34"]';
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`g34-${name}.png`) });

const song = (id: string, title: string) => ({
	id,
	title,
	artist: 'A',
	durationSec: 200,
	state: 'ready' as const,
	duet: false,
	hasGuide: true,
	signColour: 'pink' as const
});
// party.js's October night (`#night/n-oct`): two songs, a duet with Mina.
const OCT: NightRecap = {
	id: 'n-oct',
	date: 'Sat 17 Oct',
	place: "Priya's flat",
	songs: [song('valerie', 'Valerie'), song('shallow', 'Shallow')],
	cheers: 21,
	cheersUnit: 'people',
	bestSongId: 'shallow',
	// Not in tonight's room: the name comes with the ref, as D-35 sends it.
	with: { singerId: 'mina', firstName: 'Mina' },
	top: 'Mr. Brightside',
	singers: 7
};
const LIST: MeNights = {
	keep: true,
	count: 1,
	nights: [
		{
			id: OCT.id,
			date: OCT.date,
			place: OCT.place,
			songCount: 2,
			cheers: 21,
			cheersUnit: 'people',
			bestSongId: 'shallow',
			bestSong: song('shallow', 'Shallow')
		}
	]
};
const json = (data: unknown) => ({ contentType: 'application/json', body: JSON.stringify({ ok: true, data }) });

/** The October night's list and recap, answered by routes, before anything reads them. */
async function stubOctober(page: Page): Promise<void> {
	await page.route('**/api/me/nights?*', (r) => r.fulfill(json(LIST)));
	await page.route('**/api/me/nights/n-oct', (r) => r.fulfill(json(OCT)));
}

/** Your nights with the October night, then its row: the night page, read in the phone. `there`: the page is on Your
 *  nights already, stubbed, so no load of its own (which would race the in-app move there and add a history entry). */
async function october(page: Page, there = false): Promise<void> {
	if (!there) {
		await stubOctober(page);
		await page.goto('/you/nights');
	}
	await page.locator('[data-night="n-oct"]').click();
	await expect(page).toHaveURL(/\/you\/nights\/n-oct$/);
	// ENC-NGYOU-003 (night.html): a past night's heading is its date, as its first card's.
	await expect(page.locator(`${G34} h1`)).toHaveText(OCT.date);
	await expect(page.locator(`${G34} [data-card]`).first()).toContainText(OCT.date);
}

test.describe('previewed', () => {
	test('AT-YOU-06: a past night tapped pushes its recap, titled with its date, with Save picture', async ({
		world
	}) => {
		const page = await world.openPhone('Ida');
		await october(page);
		await expect(page.getByRole('button', { name: n.save })).toBeVisible();
		await page.getByRole('button', { name: en.nav.back }).click();
		await expect(page).toHaveURL(/\/you\/nights$/);
	});

	test('G-34-AT-01, AT-02, AT-03: a past night: five cards; Save picture in view at 320; quality(); Back, Back to /you', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await watchQuality(page);
		await stubOctober(page);
		await page.goto('/you');
		await page
			.locator('[data-screen="G-29"]')
			.getByRole('link', { name: new RegExp(en.you.nights.title) })
			.click();
		await expect(page).toHaveURL(/\/you\/nights$/);
		await october(page, true);
		await expect(page.locator(`${G34} [data-card]`)).toHaveCount(5);
		await expect(page.locator(`${G34} [data-card="3"]`)).toContainText('Mina');
		// #5366: each card's big line is read once; its glow copy (`neon-text`'s ::before) has empty alt text.
		for (const i of [0, 1, 2, 3, 4]) {
			const big = (await page.locator(`${G34} [data-card="${i}"] .big`).getAttribute('data-t'))!;
			const snap = await page.locator(`${G34} [data-card="${i}"]`).ariaSnapshot();
			expect(snap.split(big).length - 1, `card ${i}: ${snap}`).toBe(1);
		}
		for (const [width, height] of [
			[320, 640],
			[390, 844],
			[768, 1024],
			[1280, 800]
		] as const) {
			await page.setViewportSize({ width, height });
			if (width === 320) {
				await expect(page.getByRole('button', { name: n.save })).toBeInViewport({ ratio: 1 });
				await shot(page, 'p320');
			}
			if (width === 390) await shot(page, 'p390');
			// Only the card rail scrolls sideways (AT-02), and Save picture is the main action, in view.
			const opts = {
				scrollX: `${G34} [data-region="recap-cards"]`,
				mainAction: `${G34} [data-region="page-action"] button`,
				...(width >= 1024 ? { encoreAllowed: ['Encore'] } : {})
			};
			expect(await quality(page, opts), String(width)).toEqual([]);
		}
		// AT-03: Back to Your nights, Back to You; Forward twice returns to the night.
		await page.goBack();
		await expect(page).toHaveURL(/\/you\/nights$/);
		// G-33 §6: back from the night, focus is on the row that opened it.
		await expect(page.locator('[data-screen="G-33"] [data-night="n-oct"]')).toBeFocused();
		await page.goBack();
		await expect(page).toHaveURL(/\/you$/);
		await expect(page.locator('[data-screen="G-29"]')).toBeVisible();
		await page.goForward();
		await expect(page.locator('[data-screen="G-33"] [data-night="n-oct"]')).toBeVisible();
		await page.goForward();
		await expect(page).toHaveURL(/\/you\/nights\/n-oct$/);
	});

	test('wide (spot-night): one card across the column at 4:5, the row line under it, Save picture after; → pages on', async ({
		world
	}) => {
		const page = await world.openPhone('Wy');
		await page.setViewportSize({ width: 820, height: 1180 });
		await october(page);
		const rail = page.locator(`${G34} [data-region="recap-cards"]`);
		const card = page.locator(`${G34} [data-card="0"]`);
		const [r, c] = await Promise.all([rail.boundingBox(), card.boundingBox()]);
		expect(Math.round(c!.width)).toBe(Math.round(r!.width));
		expect(c!.height / c!.width).toBeCloseTo(5 / 4, 1);
		const metaLine = page.locator(`${G34} [data-region="night-meta"]`);
		await expect(metaLine).toHaveText(/^Priya's flat.*2 songs.*21 cheers$/);
		const meta = await metaLine.boundingBox();
		const save = page.getByRole('button', { name: n.save });
		expect((await save.boundingBox())!.y).toBeGreaterThan(meta!.y);
		// Landscape: the card gives way so Save picture, the main action, stays in view.
		await page.setViewportSize({ width: 1180, height: 820 });
		await expect(save).toBeInViewport({ ratio: 1 });
		// The five cards still page with ← / →.
		await rail.focus();
		await page.keyboard.press('ArrowRight');
		await expect.poll(() => rail.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
		await shot(page, 'wide');
	});

	test('G-34-AT-05, AT-06: an unknown night is S-03 (404); tonight, before Sam sings, says Not this time', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		const res = await page.goto('/you/nights/nope');
		expect(res?.status()).toBe(404);
		await expect(page.getByText(en.state.notFound.title)).toBeVisible();
		await expect(
			page.getByRole('link', { name: en.state.backToRoom }).or(page.getByRole('button', { name: en.state.backToRoom }))
		).toBeVisible();
		await page.goto('/you/nights/tonight');
		await expect(page.locator(`${G34} h1`)).toHaveText(en.room.sheet.tonight);
		await expect(page.locator(`${G34} [data-card="1"]`)).toContainText(n.card.notThisTime);
		await expect(page.locator(`${G34} [data-card="1"]`)).toContainText(n.card.cheeredInstead);
		await shot(page, 'tonight');
	});

	test('G-34 §5: a failed load keeps the title row, focus on its heading, and Try again reads it again (#5368)', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		let fail = true;
		await page.route('**/api/me/nights?*', (r) => r.fulfill(json(LIST)));
		await page.route('**/api/me/nights/n-oct', (r) =>
			fail
				? r.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"code":"internal"}' })
				: r.fulfill(json(OCT))
		);
		await page.goto('/you/nights');
		await page.locator('[data-night="n-oct"]').click();
		await expect(page).toHaveURL(/\/you\/nights\/n-oct$/);
		const alert = page.locator(G34).getByRole('alert');
		await expect(alert).toContainText(en.state.someDidntLoad);
		await expect(page.locator(`${G34} h1`)).toHaveText(n.title);
		await expect(page.locator(`${G34} h1`)).toBeFocused();
		await expect(page.locator(G34).getByRole('button', { name: en.nav.back })).toBeVisible();
		await expect(page.getByRole('button', { name: n.save })).toHaveCount(0);
		await shot(page, 'error');
		// A second failure draws a new alert, so a screen reader announces it again (the #5394 review, nit 3).
		await alert.evaluate((el) => ((el as HTMLElement & { first?: boolean }).first = true));
		await alert.getByRole('button', { name: en.state.tryAgain }).click();
		await expect(page.locator(`${G34} h1`)).toBeFocused();
		await expect.poll(() => alert.evaluate((el) => !!(el as HTMLElement & { first?: boolean }).first)).toBe(false);
		fail = false;
		await alert.getByRole('button', { name: en.state.tryAgain }).click();
		await expect(page.locator(`${G34} [data-card]`)).toHaveCount(5);
		await expect(page.locator(`${G34} h1`)).toBeFocused();
		await page.locator(G34).getByRole('button', { name: en.nav.back }).click();
		await expect(page).toHaveURL(/\/you\/nights$/);
	});

	test.describe('on a served fixture room', () => {
		test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });
		test("G-34 Tonight is that room's own night: Not this time at theo, your songs at the finale", async ({
			world
		}) => {
			const page = await world.openPhone('Sam');
			const card = page.locator(`${G34} [data-card="1"]`);
			await page.goto('/you/nights/tonight?at=theo');
			await expect(card).toContainText(n.card.notThisTime);
			await page.goto('/you/nights/tonight?at=finale');
			await expect(card).not.toContainText(n.card.notThisTime);
			await expect(card).toContainText('Valerie');
			await shot(page, 'tonight-finale');
		});

		test('G-34 §5: loading keeps the title row, focus on its heading and Back live, over one story card (#5538)', async ({
			world
		}) => {
			const page = await world.openPhone('Sam');
			await page.goto('/you/nights/n-oct?at=theo&state=loading');
			const body = page.locator(`${G34} [data-region="page-body"]`);
			await expect(body.locator('[data-skeleton="story"]')).toHaveCount(1);
			await expect(body.getByRole('status')).toHaveText(en.state.loading.night);
			await expect(page.locator(`${G34} h1`)).toHaveText(n.title);
			await expect(page.locator(`${G34} h1`)).toBeFocused();
			await expect(page.getByRole('button', { name: n.save })).toHaveCount(0);
			await shot(page, 'loading');
			await page.locator(G34).getByRole('button', { name: en.nav.back }).click();
			await expect(page).toHaveURL(/\/you\/nights(\?|$)/);
		});
	});

	test('G-34-AT-07, AT-08, AT-09: Tab to the rail, → to card 2, Save picture toasts; a jump under reduced motion; offline still works', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await october(page);
		// Focus arrives on the heading (§6); Back is before it, the rail next.
		await expect(page.locator(`${G34} h1`)).toBeFocused();
		await page.keyboard.press('Tab');
		const rail = page.locator(`${G34} [data-region="recap-cards"]`);
		await expect(rail).toBeFocused();
		await page.keyboard.press('ArrowRight');
		await expect(page.getByRole('article', { name: n.cardOf(2, 5) })).toBeInViewport();
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((x) => x.playState === 'running' && Number(x.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
		// Save picture: a download here (no share sheet in this browser), then the toast.
		await page.keyboard.press('Tab');
		await expect(page.getByRole('button', { name: n.save })).toBeFocused();
		const download = page.waitForEvent('download');
		await page.keyboard.press('Enter');
		await download;
		await expect(toast(page).getByText(en.toast.night.picSaved)).toBeVisible();
		await page.context().setOffline(true);
		await expect(page.locator('[data-region="conn-banner"]')).toContainText(en.state.conn.chip, {
			timeout: 15_000
		});
		await expect(page.locator(`${G34} [data-card]`)).toHaveCount(5);
		const again = page.waitForEvent('download');
		await page.getByRole('button', { name: n.save }).click();
		await again;
		await page.context().setOffline(false);
	});
});
