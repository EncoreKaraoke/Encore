// ENC-NGSET-011 Profile (settings.md `profile`, `profile-lyrics`, `profile-leave`; AT-SET-26) on a real build. Its
// switches are this phone's own (01 §4.5, AR-43, AR-44), so none of them needs the room: 320, quality(), no history
// from the switches, Reduce motion on the next pages, a phone that can't buzz, the keyboard, and offline. Leave asks
// in its row (NG-069).
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import { deviceWords } from '$lib/components/enc/device-words';
import { toastSaying } from '../../world/toast';
import { quality, watchQuality } from '../../../parity/quality';

const p = en.you.phone;
const PROFILE = '[data-region="push-page"]';
const sw = (page: Page, label: string) => page.locator(PROFILE).getByRole('switch', { name: label });
const SWITCHES = [p.buzzLabel, p.bigLyrLabel, p.rmLabel];
const leaveRow = (page: Page) => page.locator(PROFILE).getByRole('button', { name: /^Leave / });
const rowLink = (page: Page, title: string) =>
	page.locator(PROFILE).getByRole('link', { name: new RegExp(`^${title}`) });
const IN_ROW = en.confirm.inRow.leave('');

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`profile-${name}.png`) });

test.describe('previewed', () => {
	test('AT-SET-26: Profile shows the hero, the three switches, Account, Help and about and Leave, and no host tools', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.goto('/profile');
		const profile = page.locator(PROFILE);
		await expect(profile.getByRole('link', { name: en.you.name.edit })).toHaveAttribute('href', '/you/name');
		for (const label of SWITCHES) await expect(sw(page, label)).toBeVisible();
		await expect(rowLink(page, en.you.account.title)).toBeVisible();
		await expect(rowLink(page, en.you.help.title)).toBeVisible();
		await expect(leaveRow(page)).toBeVisible();
		// AT-SET-13: no host tools, and no door to Room settings or the old This phone page.
		await expect(profile.locator('a[href="/room"], a[href="/you/phone"]')).toHaveCount(0);
		await expect(profile.getByText(en.wide.shelves.title)).toHaveCount(0);
		await shot(page, 'p390');
	});

	test('AT-SET-26: Bigger lyrics on opens its preview in the row; off closes it', async ({ world }) => {
		const page = await world.openPhone('Sam');
		await page.goto('/profile');
		const preview = page.locator('[data-row="lyrics"] [data-region="lyric-preview"]');
		await expect(preview).toHaveCount(0);
		await sw(page, p.bigLyrLabel).click();
		await expect(preview).toHaveText(en.room.tvPreview.lines[0]);
		await shot(page, 'lyrics');
		await sw(page, p.bigLyrLabel).click();
		await expect(preview).toHaveCount(0);
	});

	test('AT-SET-26: Leave asks "Leave <room>?" in its row; Stay puts the row back; Leave goes to the join page', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.goto('/profile');
		const row = leaveRow(page);
		const label = (await row.textContent())!.trim();
		await row.click();
		const ask = page.locator(PROFILE).getByRole('group', { name: `${label}?` });
		await expect(ask).toBeVisible();
		// NG-069: no sheet or alert.
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(page.getByRole('alertdialog')).toHaveCount(0);
		await shot(page, 'leave');
		await expect(ask.getByRole('button', { name: IN_ROW.keep })).toBeFocused();
		await ask.getByRole('button', { name: IN_ROW.keep }).click();
		await expect(row).toBeFocused();
		await row.click();
		await ask.getByRole('button', { name: IN_ROW.act, exact: true }).click();
		await expect(page).toHaveURL(/\/join/);
	});

	test('AT-SET-26, 1736 nit: on the canvas at 1180, Leave asks in its row in the centre column; Stay, then Leave', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.setViewportSize({ width: 1180, height: 820 });
		await page.goto('/profile');
		const profile = page.locator('[data-screen="profile"]');
		const row = profile.getByRole('button', { name: /^Leave / });
		await expect(row).toBeEnabled({ timeout: 15_000 });
		const label = (await row.textContent())!.trim();
		await row.click();
		const ask = profile.getByRole('group', { name: `${label}?` });
		await expect(ask).toBeVisible();
		const sheets = page.locator(':is([role="dialog"], [role="alertdialog"], [data-region="confirm-pair"])');
		await expect(sheets).toHaveCount(0);
		await expect(ask.getByRole('button', { name: IN_ROW.keep })).toBeFocused();
		await shot(page, 'leave-w1180');
		await page.keyboard.press('Escape');
		await expect(row).toBeFocused();
		await row.click();
		await ask.getByRole('button', { name: IN_ROW.keep }).click();
		await expect(ask).toHaveCount(0);
		await row.click();
		await ask.getByRole('button', { name: IN_ROW.act, exact: true }).click();
		await expect(page).toHaveURL(/\/join$/);
		await expect(toastSaying(page, en.toast.you.left)).toBeVisible();
	});

	test('1736 nits: the hero avatar is an outline ring in your colour; no hairline under a group’s last row', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.goto('/profile');
		const avatar = page.locator('[data-region="profile-hero"] .avatar');
		await expect(avatar).toBeVisible();
		const look = await avatar.evaluate((el) => {
			const s = getComputedStyle(el);
			const raised = Object.assign(document.createElement('i'), {});
			raised.style.color = 'var(--enc-color-surface-raised)';
			document.body.append(raised);
			const surface = getComputedStyle(raised).color;
			raised.remove();
			return { bg: s.backgroundColor, surface, border: s.borderTopStyle, glow: s.boxShadow };
		});
		expect(look.bg).toBe(look.surface);
		expect(look.border).toBe('solid');
		expect(look.glow).not.toBe('none');
		const under = await page
			.locator('[data-screen="profile"] .setcard')
			.evaluateAll((cards) => cards.map((c) => getComputedStyle(c).borderBottomStyle));
		expect(under.length).toBeGreaterThan(0);
		expect(new Set(under)).toEqual(new Set(['none']));
	});

	test('1736 nit: the old /you/phone lands on Profile', async ({ world }) => {
		const page = await world.openPhone('Sam');
		const res = await page.request.get('/you/phone', { maxRedirects: 0 });
		expect(res.status()).toBe(308);
		expect(res.headers().location).toBe('/profile');
		await page.goto('/you/phone');
		await expect(page).toHaveURL(/\/profile$/);
		await expect(page.locator('[data-screen="profile"]')).toBeVisible();
	});

	test('Profile at 320 keeps the switches in view; quality() at four widths', async ({ world }) => {
		const page = await world.openPhone('Sam');
		await watchQuality(page);
		for (const [width, height] of [
			[320, 640],
			[390, 844],
			[768, 1024],
			[1280, 800]
		] as const) {
			await page.setViewportSize({ width, height });
			await page.goto('/profile');
			// AT-W-30: the canvas keeps Home shelves.
			await expect(page.locator(PROFILE).getByText(en.wide.shelves.title)).toHaveCount(width >= 600 ? 1 : 0);
			if (width === 320) {
				await expect(sw(page, p.buzzLabel)).toBeInViewport({ ratio: 1 });
				await shot(page, 'p320');
			}
			if (width === 1280) await shot(page, 'w1280');
			// Wide, the rail carries the app's name (G-19 AT-09); it is not guest copy.
			const opts = width >= 1024 ? { encoreAllowed: ['Encore'] } : {};
			expect(await quality(page, opts), String(width)).toEqual([]);
		}
	});

	// AT-W-28 (NEW-06): a fresh room has no ended night, so `GET /api/me/stats` answers through a route.
	test('AT-W-28: the avatar opens Profile, whose hero reads "N sung · M nights", at 390 and on the canvas', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		const stats = { songs: 23, nights: 6, cheers: 214 };
		await page.route('**/api/me/stats', (r) =>
			r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, data: stats }) })
		);
		const line = page.locator(`${PROFILE} [data-region="profile-stats"]`);
		for (const [width, height, name] of [
			[390, 844, 'stats-p390'],
			[1280, 800, 'stats-w1280']
		] as const) {
			await page.setViewportSize({ width, height });
			// The canvas band's avatar is You's door (ENC-NGW-001), so Profile opens there by its URL.
			if (width === 390) {
				await page.goto('/');
				await page.getByRole('link', { name: en.nav.profile, exact: true }).first().click();
			} else await page.goto('/profile');
			await expect(page).toHaveURL(/\/profile$/);
			if (width === 1280) await expect(page.locator('[data-centre-page]')).toBeVisible();
			await expect(line).toHaveText(p.stats(23, 6));
			await expect(line).toHaveText('23 sung · 6 nights');
			// The push's slide has ended (finite animations only; a glow may loop).
			const sliding = () =>
				page.evaluate(
					() =>
						document
							.getAnimations()
							.filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity).length
				);
			await expect.poll(sliding).toBe(0);
			await shot(page, name);
		}
	});

	test('AT-W-28: "–" before any count, the last count while a read fails, and no line at 0 and 0', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		const line = page.locator(`${PROFILE} [data-region="profile-stats"]`);
		const ok = (songs: number, nights: number) => JSON.stringify({ ok: true, data: { songs, nights, cheers: 0 } });
		const held: { answer?: () => void } = {};
		await page.route('**/api/me/stats', async (r) => {
			await new Promise<void>((go) => (held.answer = go));
			await r.fulfill({ contentType: 'application/json', body: ok(1, 1) });
		});
		await page.goto('/profile');
		await expect(line).toHaveText('– sung · – nights');
		await expect.poll(() => !!held.answer).toBe(true);
		held.answer?.();
		await expect(line).toHaveText('1 sung · 1 night');
		// A failed read keeps the last count, in-app (the cache is the page's, not the reload's).
		await page.unroute('**/api/me/stats');
		await page.route('**/api/me/stats', (r) =>
			r.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"code":"internal"}' })
		);
		await rowLink(page, en.you.account.title).click();
		await expect(page).toHaveURL(/\/you\/account$/);
		await page.goBack();
		await expect(line).toHaveText('1 sung · 1 night');
		// Nothing sung yet (a first-time guest, Keep off): no line.
		await page.unroute('**/api/me/stats');
		await page.route('**/api/me/stats', (r) => r.fulfill({ contentType: 'application/json', body: ok(0, 0) }));
		await page.reload();
		await expect(page.locator(PROFILE).getByRole('link', { name: en.you.name.edit })).toBeVisible();
		await expect(line).toHaveCount(0);
	});

	test('the switches add no history entry; Back from Account lands on its row', async ({ world }) => {
		const page = await world.openPhone('Sam');
		await page.goto('/');
		await page.goto('/profile');
		const before = await page.evaluate(() => history.length);
		for (const label of SWITCHES.slice(1)) await sw(page, label).click();
		expect(await page.evaluate(() => history.length)).toBe(before);
		await rowLink(page, en.you.account.title).click();
		await expect(page).toHaveURL(/\/you\/account$/);
		await page.goBack();
		await expect(rowLink(page, en.you.account.title)).toBeFocused();
	});

	test('Reduce motion sets data-motion="reduce"; Discover and Now then run no finite animation', async ({ world }) => {
		const page = await world.openPhone('Sam');
		await page.goto('/profile');
		await sw(page, p.rmLabel).click();
		await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduce');
		const running = () =>
			page.evaluate(
				() =>
					document
						.getAnimations()
						.filter(
							(a) =>
								a.playState === 'running' &&
								Number.isFinite(Number(a.effect?.getTiming().iterations)) &&
								Number(a.effect?.getTiming().duration) > 1
						).length
			);
		await page.goto('/');
		await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduce');
		expect(await running()).toBe(0);
		// On a phone /line is Now (ENC-NGBE-090), a page with no bar.
		await page.goto('/line');
		await expect(page.locator('[data-region="now-page"]')).toBeVisible();
		expect(await running()).toBe(0);
	});

	test("a phone that can't buzz: Buzz is disabled, off, and says why", async ({ world }) => {
		const page = await world.openPhone('Sam');
		await page.addInitScript(() => {
			delete (Navigator.prototype as { vibrate?: unknown }).vibrate;
		});
		await page.goto('/profile');
		const buzz = sw(page, p.buzzLabel);
		await expect(buzz).toBeDisabled();
		await expect(buzz).toHaveAttribute('aria-checked', 'false');
		await expect(buzz).toHaveAccessibleDescription(p.buzzCant);
	});

	test.describe('on a served fixture room', () => {
		test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });
		test("`?state=no-buzz` draws a phone that can't buzz (#5369 nit 14)", async ({ world }) => {
			const page = await world.openPhone('Sam');
			const res = await page.goto('/profile?at=theo&state=no-buzz');
			expect(res?.status()).toBe(200);
			const buzz = sw(page, p.buzzLabel);
			await expect(buzz).toBeDisabled();
			await expect(buzz).toHaveAccessibleDescription(p.buzzCant);
		});

		test('AT-W-29: on the canvas Account reads "Kept on this device"', async ({ world }) => {
			const page = await world.openPhone('Sam');
			await page.setViewportSize({ width: 1180, height: 820 });
			await page.goto('/profile?at=theo&state=login');
			await expect(rowLink(page, en.you.account.title)).toContainText(deviceWords(en.you.account.stateKept));
		});
	});

	test('the hero link, then the three switches in order; Space toggles each; focus stays on each', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.goto('/profile');
		// Focus arrives on the heading (§6); the hero's link is next, then the three switches.
		await expect(page.locator(`${PROFILE} h1`)).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(page.locator(PROFILE).getByRole('link', { name: en.you.name.edit })).toBeFocused();
		for (const label of SWITCHES) {
			await page.keyboard.press('Tab');
			const s = sw(page, label);
			await expect(s).toBeFocused();
			const was = await s.getAttribute('aria-checked');
			await page.keyboard.press('Space');
			await expect(s).toHaveAttribute('aria-checked', was === 'true' ? 'false' : 'true');
			await expect(s).toBeFocused();
			const ring = await s.evaluate((el) => getComputedStyle(el).outlineStyle);
			expect(ring, `${label} shows a focus ring`).not.toBe('none');
		}
	});

	test('offline, the banner shows, Reduce motion still toggles and stays, and Leave is off', async ({ world }) => {
		const page = await world.openPhone('Sam');
		await page.goto('/profile');
		await page.context().setOffline(true);
		await expect(page.locator('[data-region="conn-banner"]')).toBeVisible({ timeout: 15_000 });
		await sw(page, p.rmLabel).click();
		await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduce');
		const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('enc-device') ?? '{}').reduceMotion);
		expect(kept).toBe(true);
		await expect(leaveRow(page)).toBeDisabled();
		await page.context().setOffline(false);
	});
});
