// ENC-YOU-131, ENC-NGSET-011 (G-31 Account; D-34, DL-E-04, AT-SET-27): /you/account on a real build, through the
// real D-34 routes: tonight only, Keep on (kept), a password set (has login), Sign out other phones and Keep off asked
// in their rows (Cancel, then the act), a failed save, offline, the keyboard, reduced motion, 320 and quality().
// G-32's page and Username in its row are probed in you-password.spec.ts; Log out and Delete your history in
// you-exits.spec.ts.
import type { Page, Request } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { toastSaying } from '../../world/toast';
import { ask, keepSwitch } from '../../world/exits';
import { en } from '$lib/copy/en';
import { quality, watchQuality } from '../../../parity/quality';

const a = en.you.account;
const G31 = '[data-screen="G-31"]';
const keep = (page: Page) => keepSwitch(page);
/** The password row: a link once kept, an aria-disabled button while not kept (a tap says why). */
const pwRow = (page: Page) => page.locator(`${G31} .setr`).filter({ hasText: en.join.login.password });
const signOut = (page: Page) => page.locator(`${G31} [data-row="signout"] button[data-confirm-row]`);
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`g31-${name}.png`) });

/** Every write to the D-34 account routes this page sends. */
function writes(page: Page): string[] {
	const sent: string[] = [];
	page.on('request', (r: Request) => {
		const u = new URL(r.url());
		if (r.method() !== 'GET' && /^\/api\/me\/(keep|sessions\/others)$/.test(u.pathname))
			sent.push(`${r.method()} ${u.pathname}`);
	});
	return sent;
}
const hydrated = (page: Page) => expect(page.locator(`${G31} h1`)).toBeFocused({ timeout: 15_000 });

test.describe('previewed', () => {
	test('G-31-AT-01, AT-02, AT-05: tonight only; Keep in view at 320; quality() at four widths', async ({ world }) => {
		const page = await world.openPhone('Sam');
		await watchQuality(page);
		for (const [width, height] of [
			[320, 640],
			[390, 844],
			[768, 1024],
			[1280, 800]
		] as const) {
			await page.setViewportSize({ width, height });
			await page.goto('/you/account');
			// ENC-NGSET-015: from 600 px Account is Profile's right side, named by its lit row.
			if (width >= 600) await expect(page.getByRole('region', { name: a.title }).locator(G31)).toBeVisible();
			else await expect(page.locator(`${G31} h1`)).toHaveText(a.title);
			if (width === 320) {
				// In view and clear of the Now bar.
				const sw = (await page.locator(`${G31} [data-row="keep"] .tgl`).boundingBox())!;
				const bar = (await page.locator('[data-region="nowbar"]').boundingBox())!;
				expect(sw.y + sw.height).toBeLessThanOrEqual(bar.y);
				await shot(page, 'tonight-p320');
			}
			if (width === 390) await shot(page, 'tonight-p390');
			const opts = width >= 1024 ? { encoreAllowed: ['Encore'] } : {};
			expect(await quality(page, opts), String(width)).toEqual([]);
		}
		// AT-05 default (settings.md `account`): no state plate or group title; the password row dimmed; no Username,
		// Sign out, Log out or Delete your history.
		await page.setViewportSize({ width: 390, height: 844 });
		await expect(page.locator(`${G31} [data-region="account-state"]`)).toHaveCount(0);
		await expect(page.locator(`${G31} h2`)).toHaveCount(0);
		const pw = pwRow(page);
		await expect(pw).toHaveAttribute('aria-disabled', 'true');
		// Lean P3: the dimmed row reads why, and a tap toasts it and opens nothing. `force`: Playwright won't tap an
		// aria-disabled control, which is the tap P3 answers.
		await expect(pw).toHaveAccessibleDescription(new RegExp(a.keepFirst));
		await expect(pw).not.toContainText(a.keepFirst);
		await pw.click({ force: true });
		await expect(page.locator('[data-sonner-toaster]').getByText(a.keepFirst)).toBeVisible();
		await shot(page, 'tap-reason-p390');
		await expect(page).toHaveURL(/\/you\/account$/);
		for (const row of ['username', 'signout', 'logout', 'delhist'])
			await expect(page.locator(`${G31} [data-row="${row}"]`)).toHaveCount(0);
	});

	test('G-31-AT-05, AT-03, AT-07, AT-11: kept, a login, Sign out other phones and Keep off asked in their rows', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		const sent = writes(page);
		await page.goto('/you/account');
		await hydrated(page);
		await keep(page).click();
		await expect(keep(page)).toHaveAttribute('aria-checked', 'true');
		await expect(pwRow(page)).not.toHaveAttribute('aria-disabled', 'true');
		await shot(page, 'kept');
		// AT-03: the password row opens G-32's page; Back returns here, then Back reaches Profile, Account's door
		// (ENC-NGYOU-001).
		await page.goto('/profile');
		await page
			.locator('[data-screen="profile"]')
			.getByRole('link', { name: new RegExp(a.title) })
			.click();
		await expect(page).toHaveURL(/\/you\/account$/);
		await pwRow(page).click();
		await expect(page).toHaveURL(/\/you\/account\/password$/);
		await page.goBack();
		await expect(page).toHaveURL(/\/you\/account$/);
		await page.goBack();
		await expect(page).toHaveURL(/\/profile$/);
		// A login, as G-32 sets it: the Password row says Set, and Username and Sign out show.
		const name = `sam${Date.now().toString(36)}`;
		const res = await page.request.put('/api/me/password', { data: { username: name, password: 'singalong42' } });
		expect(res.status()).toBe(200);
		await page.goto('/you/account');
		await hydrated(page);
		await expect(pwRow(page)).toContainText(a.pwSet);
		await expect(page.locator(`${G31} [data-row="username"]`)).toContainText(name);
		await shot(page, 'login');
		// AT-07: Sign out other phones asks in its row; Cancel sends nothing; the act signs out and toasts; no history
		// entry.
		const before = await page.evaluate(() => history.length);
		await signOut(page).click();
		await expect(ask(page)).toContainText(a.signOutConfirm.title);
		await expect(page.getByRole('alertdialog')).toHaveCount(0);
		await shot(page, 'signout-ask');
		await ask(page).getByRole('button', { name: en.state.cancel }).click();
		await expect(signOut(page)).toBeFocused();
		await expect(ask(page)).toHaveCount(0);
		expect(sent.filter((s) => s.endsWith('/sessions/others'))).toHaveLength(0);
		await signOut(page).click();
		await ask(page).getByRole('button', { name: a.signOutConfirm.yes }).click();
		await expect(toastSaying(page, a.signedOut)).toBeVisible();
		await expect(ask(page)).toHaveCount(0);
		expect(sent.filter((s) => s.endsWith('/sessions/others'))).toHaveLength(1);
		expect(await page.evaluate(() => history.length)).toBe(before);
		// AT-11: Keep off asks in its row; Cancel (and Esc) leave it on and send nothing.
		await keep(page).click();
		await expect(ask(page)).toContainText(a.keepOffConfirm.title);
		await expect(page.getByRole('alertdialog')).toHaveCount(0);
		await shot(page, 'forget-ask');
		await page.keyboard.press('Escape');
		await expect(keep(page)).toBeFocused();
		await expect(ask(page)).toHaveCount(0);
		await keep(page).click();
		await ask(page).getByRole('button', { name: en.state.cancel }).click();
		await expect(keep(page)).toHaveAttribute('aria-checked', 'true');
		await expect(ask(page)).toHaveCount(0);
		expect(sent.filter((s) => s === 'DELETE /api/me/keep')).toHaveLength(0);
		await keep(page).click();
		await ask(page).getByRole('button', { name: a.keepOffConfirm.yes }).click();
		await expect(keep(page)).toHaveAttribute('aria-checked', 'false');
		await expect(pwRow(page)).toHaveAttribute('aria-disabled', 'true');
		await expect(page.locator(`${G31} [data-row="username"]`)).toHaveCount(0);
		await expect(page.locator(`${G31} h1`)).toBeFocused();
		expect(sent.filter((s) => s === 'DELETE /api/me/keep')).toHaveLength(1);
	});

	test('G-31-AT-06, AT-10: a failed save leaves the switch and says so; offline nothing is sent; a rate-limited Sign out says Too many tries', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		const sent = writes(page);
		await page.route('**/api/me/keep', (r) =>
			r.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"code":"internal"}' })
		);
		await page.goto('/you/account');
		await hydrated(page);
		await keep(page).click();
		await expect(toastSaying(page, en.state.couldntSave)).toBeVisible();
		await expect(keep(page)).toHaveAttribute('aria-checked', 'false');
		await shot(page, 'save-fails');
		await page.unroute('**/api/me/keep');
		const before = sent.length;
		await page.context().setOffline(true);
		await expect(page.locator('[data-region="conn-banner"]')).toBeVisible({ timeout: 15_000 });
		// Offline the switch is aria-disabled (#6322), so the tap is forced, as a finger's would land.
		await keep(page).click({ force: true });
		// The toast is S-01 §6's tapToast (#4990).
		await expect(page.locator('[data-sonner-toaster]').getByText(en.state.conn.tapToast)).toBeVisible();
		expect(sent.length).toBe(before);
		await page.context().setOffline(false);
		// The #2712 review: a rate-limited Sign out other phones says Too many tries, not Couldn't save.
		expect((await page.request.post('/api/me/keep')).ok()).toBe(true);
		const login = { username: `sam${Date.now().toString(36)}`, password: 'singalong42' };
		expect((await page.request.put('/api/me/password', { data: login })).status()).toBe(200);
		await page.goto('/you/account');
		await hydrated(page);
		await page.route('**/api/me/sessions/others', (r) =>
			r.fulfill({ status: 429, json: { ok: false, code: 'rate_limited', retryable: true } })
		);
		await signOut(page).click();
		await ask(page).getByRole('button', { name: a.signOutConfirm.yes }).click();
		await expect(toastSaying(page, en.errors.rate_limited)).toBeVisible();
	});

	test('#6322, #6267 S-01 §6: offline, Sign out other phones and Log out say why and ask nothing; a tap toasts', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		expect((await page.request.post('/api/me/keep')).ok()).toBe(true);
		const login = { username: `sam${Date.now().toString(36)}`, password: 'singalong42' };
		expect((await page.request.put('/api/me/password', { data: login })).status()).toBe(200);
		const sent = writes(page);
		await page.goto('/you/account');
		await hydrated(page);
		await page.context().setOffline(true);
		await expect(page.locator('[data-region="conn-banner"]')).toBeVisible({ timeout: 15_000 });
		const why = new RegExp(`^${en.state.conn.tapToast}$`);
		const logOut = page.locator(`${G31} [data-row="logout"] button[data-confirm-row]`);
		for (const row of [signOut(page), logOut]) {
			await expect(row).toHaveAttribute('aria-disabled', 'true');
			await expect(row).not.toHaveAttribute('disabled');
			await expect(row).toHaveAccessibleDescription(why);
		}
		await signOut(page).click({ force: true });
		await expect(toastSaying(page, en.state.conn.tapToast)).toBeVisible();
		await expect(page.locator('[data-confirm-row="open"]')).toHaveCount(0);
		expect(sent).toEqual([]);
		await page.context().setOffline(false);
		await expect(signOut(page)).not.toHaveAttribute('aria-disabled', { timeout: 15_000 });
	});

	test('G-31-AT-08, AT-09: Back, the heading, Keep in order; Space toggles Keep; the switch runs no animation under reduced motion', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/you/account');
		await expect(page.locator(`${G31} h1`)).toBeFocused();
		await page.keyboard.press('Shift+Tab');
		await expect(page.locator(G31).getByRole('button', { name: en.nav.back })).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(keep(page)).toBeFocused();
		await page.keyboard.press('Space');
		await expect(keep(page)).toHaveAttribute('aria-checked', 'true');
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((x) => x.playState === 'running' && Number(x.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
		await page.keyboard.press('Tab');
		await expect(page.locator(G31).getByRole('link', { name: new RegExp(en.join.login.password) })).toBeFocused();
	});
});
