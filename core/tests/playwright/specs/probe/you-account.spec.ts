// ENC-YOU-131 (G-31 Account; D-34, DL-E-04, C-SET-01): /you/account on a real build, previewed (DL-BLD-58), through
// the real D-34 routes: tonight only, Keep on (kept), a password set (has login), Sign out other phones, Keep off's
// confirm (Cancel, then Forget me), a failed save, offline, the keyboard, reduced motion, 320 × 130 % and quality().
// shortcut: AT-04's parity pairs run once G-29's switch PR serves /you unpreviewed (as you.spec.ts); the `?state=`
// cases are reached through the real routes. G-32's sheet is probed in you-password.spec.ts.
import type { Page, Request } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { toast } from '../../world/toast';
import { en } from '$lib/copy/en';
import { splitDots } from '$lib/copy/sep';
import { quality, watchQuality } from '../../../parity/quality';

const a = en.you.account;
/** The plate is a DotLine (#4219): its dots are `::before` with empty alt text, so its text is the items. */
const tonight = splitDots(a.stateTonight).join('');
const G31 = '[data-screen="G-31"]';
const keep = (page: Page) => page.locator(G31).getByRole('switch', { name: a.keep });
const plate = (page: Page) => page.locator(`${G31} [data-region="account-state"]`);
/** The password row: a link once kept, an aria-disabled button while not kept (a tap says why). */
const pwRow = (page: Page) => page.locator(`${G31} .setr`).filter({ hasText: a.loginElsewhere });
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

test.describe('previewed', () => {
	test('G-31-AT-01, AT-02, AT-05: tonight only; Keep in view at 320 × 130 %; quality() at four widths × 100 and 130 %', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await watchQuality(page);
		for (const [width, height] of [
			[320, 640],
			[390, 844],
			[768, 1024],
			[1280, 800]
		] as const)
			for (const text of [false, true]) {
				await page.setViewportSize({ width, height });
				await page.goto('/you/account');
				await expect(page.locator(`${G31} h1`)).toHaveText(a.title);
				await page.evaluate((big) => {
					if (big) document.documentElement.dataset.text = '130';
					else delete document.documentElement.dataset.text;
				}, text);
				if (width === 320 && text) {
					// In view and clear of the Now bar.
					const sw = (await keep(page).locator('.tgl').boundingBox())!;
					const bar = (await page.locator('[data-region="nowbar"]').boundingBox())!;
					expect(sw.y + sw.height).toBeLessThanOrEqual(bar.y);
					await shot(page, 'tonight-p320-t130');
				}
				if (width === 390 && !text) await shot(page, 'tonight-p390');
				const opts = width >= 1024 ? { encoreAllowed: ['Encore'] } : {};
				expect(await quality(page, opts), `${width} at ${text ? 130 : 100} %`).toEqual([]);
			}
		// AT-05 default: the state plate, the password row disabled, no footnote (R5-42), no Sign out.
		await expect(plate(page)).toHaveText(tonight);
		const pw = pwRow(page);
		await expect(pw).toHaveAttribute('aria-disabled', 'true');
		await expect(page.locator(`${G31} [data-region="footnote"]`)).toHaveCount(0);
		// Lean P3: the dimmed row reads why, and a tap toasts it and opens no sheet. `force`: Playwright won't tap an
		// aria-disabled control, which is the tap P3 answers.
		await expect(pw).toHaveAccessibleDescription(new RegExp(a.keepFirst));
		await expect(pw).not.toContainText(a.keepFirst);
		await page.setViewportSize({ width: 390, height: 844 });
		await page.evaluate(() => delete document.documentElement.dataset.text);
		await pw.click({ force: true });
		await expect(page.locator('[data-sonner-toaster]').getByText(a.keepFirst)).toBeVisible();
		await expect(page.locator('[data-sonner-toast]').filter({ hasText: a.keepFirst })).toHaveCSS('opacity', '1');
		await shot(page, 'tap-reason-p390');
		await expect(page).toHaveURL(/\/you\/account$/);
		await expect(page.locator(G31).getByText(a.signOut)).toHaveCount(0);
	});

	test('G-31-AT-05, AT-03, AT-07, AT-11: kept, a login, Sign out other phones; Keep off asks, Cancel sends nothing, Forget me forgets', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		const sent = writes(page);
		await page.goto('/you/account');
		await keep(page).click();
		await expect(keep(page)).toHaveAttribute('aria-checked', 'true');
		await expect(plate(page)).toHaveText(a.stateKept);
		await shot(page, 'kept');
		// AT-03: the password row opens G-32's shallow entry; Back closes it, then Back reaches /you.
		await page.goto('/you');
		await page
			.locator('[data-screen="G-29"]')
			.getByRole('link', { name: new RegExp(en.you.home.account) })
			.click();
		await expect(page).toHaveURL(/\/you\/account$/);
		await page
			.locator(G31)
			.getByRole('link', { name: new RegExp(a.loginElsewhere) })
			.click();
		await expect(page).toHaveURL(/\/you\/account\/password$/);
		await page.goBack();
		await expect(page).toHaveURL(/\/you\/account$/);
		await page.goBack();
		await expect(page).toHaveURL(/\/you$/);
		// A login, as G-32 sets it.
		const res = await page.request.put('/api/me/password', {
			data: { username: `sam${Date.now()}`, password: 'singalong42' }
		});
		expect(res.status()).toBe(200);
		await page.goto('/you/account');
		await expect(plate(page)).toHaveText(a.stateLogin);
		const change = page.locator(G31).getByRole('link', { name: new RegExp(a.changePw) });
		await expect(change).toContainText(a.changePwHint);
		await shot(page, 'login');
		// AT-07: Sign out other phones confirms, signs out, toasts; no history entry.
		const before = await page.evaluate(() => history.length);
		await page
			.locator(G31)
			.getByRole('button', { name: new RegExp(a.signOut) })
			.click();
		const confirm = page.getByRole('alertdialog', { name: a.signOutConfirm.title });
		await expect(confirm).toBeVisible();
		await confirm.getByRole('button', { name: a.signOutConfirm.yes }).click();
		await expect(toast(page).getByText(a.signedOut)).toBeVisible();
		expect(await page.evaluate(() => history.length)).toBe(before);
		// AT-11: Keep off asks first; Cancel leaves it on and sends nothing.
		await keep(page).click();
		const forget = page.getByRole('alertdialog', { name: a.keepOffConfirm.title });
		await expect(forget).toBeVisible();
		await shot(page, 'forget-confirm');
		await forget.getByRole('button', { name: en.state.cancel }).click();
		await expect(keep(page)).toHaveAttribute('aria-checked', 'true');
		expect(sent.filter((s) => s === 'DELETE /api/me/keep')).toHaveLength(0);
		await keep(page).click();
		await page
			.getByRole('alertdialog', { name: a.keepOffConfirm.title })
			.getByRole('button', { name: a.keepOffConfirm.yes })
			.click();
		await expect(plate(page)).toHaveText(tonight);
		await expect(keep(page)).toHaveAttribute('aria-checked', 'false');
		await expect(pwRow(page)).toHaveAttribute('aria-disabled', 'true');
		expect(sent.filter((s) => s === 'DELETE /api/me/keep')).toHaveLength(1);
	});

	test('G-31-AT-06, AT-10: a failed save rolls the switch back and says so; offline nothing is sent', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		const sent = writes(page);
		await page.route('**/api/me/keep', (r) =>
			r.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"code":"internal"}' })
		);
		await page.goto('/you/account');
		// Hydrated (G-31 focuses its heading on mount): a tap on the server's switch sends nothing (#4092).
		await expect(page.locator(`${G31} h1`)).toBeFocused({ timeout: 15_000 });
		await keep(page).click();
		await expect(keep(page)).toHaveAttribute('aria-checked', 'false');
		await expect(keep(page)).toContainText(en.state.couldntSave);
		await shot(page, 'save-fails');
		await page.unroute('**/api/me/keep');
		const before = sent.length;
		await page.context().setOffline(true);
		await expect(page.locator('[data-region="conn-banner"]')).toBeVisible({ timeout: 15_000 });
		await keep(page).click();
		await expect(keep(page)).toContainText(en.state.couldntSave);
		// The toast (the banner says the same words in its own plate).
		await expect(
			page.locator('[data-sonner-toaster]').getByText(`${en.nowbar.reconnecting} ${en.state.conn.wait}`)
		).toBeVisible();
		expect(sent.length).toBe(before);
		await page.context().setOffline(false);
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
		await expect(page.locator(G31).getByRole('link', { name: new RegExp(a.loginElsewhere) })).toBeFocused();
	});
});
