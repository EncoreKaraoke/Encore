// ENC-YOU-132, ENC-NGSET-011 (G-32 Password; D-34, DL-BLD-42, AT-SET-27): the page under Account on a real build,
// through the real D-34 routes: set (a username and the password twice), change (the current password, other phones
// signed out), Account's Username edited in its row with the current password, the checks, the keyboard, reduced
// motion, 320 and quality().
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import { quality, watchQuality } from '../../../parity/quality';
import { returningData } from '../../world/join';
import { toastSaying } from '../../world/toast';

const p = en.you.password;
const u = en.you.username;
const a = en.you.account;
const PAGE = '[data-screen="G-32"]';
const NEW = en.join.login.newPassword;
const PW = 'singalong42';

/** Sam, kept on this phone, on G-31. */
async function keptSam(world: World, name = 'Sam'): Promise<Page> {
	const page = await world.openPhone(name);
	expect((await page.request.post('/api/me/keep')).status()).toBe(200);
	await page.goto('/you/account');
	await expect(page.locator('[data-screen="G-31"] h1')).toBeFocused({ timeout: 15_000 });
	return page;
}
/** The canvas (from 37.5em) holds Password in Profile's right pane (ENC-NGSET-015). */
const CANVAS_MIN = 600;
/** The right pane, named by the page it shows. */
const pane = (page: Page) => page.getByRole('region', { name: en.join.login.password });
/** Account's Password row, then G-32 hydrated: its heading takes focus, or in the pane its first field. */
const openPage = async (page: Page, split = false) => {
	await page
		.locator('[data-screen="G-31"]')
		.getByRole('link', { name: new RegExp(`^${en.join.login.password}`) })
		.click();
	await expect(page).toHaveURL(/\/you\/account\/password$/);
	if (!split) return expect(page.locator(`${PAGE} h1`)).toBeFocused({ timeout: 15_000 });
	await expect(pane(page).locator(PAGE)).toBeVisible({ timeout: 15_000 });
	await expect(page.locator(`${PAGE} h1`)).toHaveCount(0);
	await expect(page.locator(`${PAGE} input`).first()).toBeFocused();
};
const form = (page: Page) => page.locator(PAGE);
const fill = async (page: Page, fields: Record<string, string>) => {
	for (const [label, value] of Object.entries(fields)) await form(page).getByLabel(label, { exact: true }).fill(value);
};
const save = (page: Page) => form(page).getByRole('button', { name: en.you.name.save }).click();
const uniq = () => `sam${Date.now().toString(36)}`;
const userRow = (page: Page) => page.locator('[data-screen="G-31"] [data-row="username"]');

test.describe('previewed', () => {
	test('G-32-AT-01, AT-02, AT-03: Save in view at 320; quality() at four widths; Back to Account; not kept lands there', async ({
		world
	}) => {
		const page = await keptSam(world);
		await watchQuality(page);
		for (const [width, height] of [
			[320, 640],
			[390, 844],
			[768, 1024],
			[1280, 800]
		] as const) {
			await page.setViewportSize({ width, height });
			await page.goto('/you/account');
			const split = width >= CANVAS_MIN;
			await openPage(page, split);
			if (!split) await expect(form(page).locator('h1')).toHaveText(en.join.login.password);
			if (width === 320) {
				await expect(form(page).getByRole('button', { name: en.you.name.save })).toBeInViewport({ ratio: 1 });
				await page.screenshot({ path: test.info().outputPath('g32-set-p320.png') });
			}
			if (width === 1280) await page.screenshot({ path: test.info().outputPath('g32-set-w1280.png') });
			const opts = width >= 1024 ? { encoreAllowed: ['Encore'] } : {};
			expect(await quality(page, opts), String(width)).toEqual([]);
			// C5: no field under 16 px.
			for (const size of await form(page)
				.locator('input')
				.evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).fontSize))))
				expect(size).toBeGreaterThanOrEqual(16);
		}
		// AT-03: Back returns to Account, and what was typed is gone when it opens again.
		await page.setViewportSize({ width: 390, height: 844 });
		await fill(page, { [NEW]: 'typed' });
		await form(page).getByRole('button', { name: en.nav.back }).click();
		await expect(page).toHaveURL(/\/you\/account$/);
		await openPage(page);
		await expect(form(page).getByLabel(NEW, { exact: true })).toHaveValue('');
		// A phone that isn't kept has no password to set: a cold load lands on Account.
		const guest = await world.openPhone('Bo');
		await guest.goto('/you/account/password');
		await expect(guest).toHaveURL(/\/you\/account$/, { timeout: 15_000 });
	});

	test('G-32-AT-05, AT-06, AT-08, AT-10: the checks; set: one PUT, the toast, Account says Set; Enter; the password goes nowhere else', async ({
		world
	}) => {
		const page = await keptSam(world);
		const seen: string[] = [];
		page.on('request', (r) => seen.push(`${r.method()} ${r.url()} ${r.postData() ?? ''}`));
		await openPage(page);
		await page.screenshot({ path: test.info().outputPath('g32-set-p390.png') });
		// AT-08: from the heading, the fields in order, then Save.
		const order: string[] = [];
		for (let i = 0; i < 4; i++) {
			await page.keyboard.press('Tab');
			order.push(await page.evaluate(() => document.activeElement?.id || (document.activeElement?.textContent ?? '')));
		}
		expect(order.slice(0, 3)).toEqual(['un', 'pw1', 'pw2']);
		expect(order[3]).toContain(en.you.name.save);
		// AT-05: too short, then don't match; New password focused each time; nothing sent.
		const name = uniq();
		await fill(page, { [u.label]: name, [NEW]: 'abc', [p.pw2]: 'abc' });
		await save(page);
		const plate = form(page).getByRole('alert');
		await expect(plate).toContainText(p.shortTitle);
		await expect(plate).toContainText('Use 8 letters or more.');
		await expect(form(page).getByLabel(NEW, { exact: true })).toBeFocused();
		// #5362: a screen reader hears it with the field, and it is in view.
		await expect(form(page).getByLabel(NEW, { exact: true })).toHaveAccessibleDescription(new RegExp(p.shortTitle));
		await expect(plate).toBeInViewport({ ratio: 1 });
		await page.screenshot({ path: test.info().outputPath('g32-short-p390.png') });
		await fill(page, { [NEW]: 'abcdefgh', [p.pw2]: 'abcdefgx' });
		await save(page);
		await expect(plate).toContainText(p.matchTitle);
		await expect(form(page).getByLabel(NEW, { exact: true })).toBeFocused();
		expect(seen.filter((s) => s.includes('/api/me/password'))).toHaveLength(0);
		// AT-06 with AT-08's Enter: valid twice, Enter in Type it again saves.
		await fill(page, { [NEW]: PW, [p.pw2]: PW });
		await form(page).getByLabel(p.pw2, { exact: true }).press('Enter');
		// The username just set, not the display name (the #4980 ruling on G-32).
		await expect(toastSaying(page, p.doneSet(name))).toBeVisible();
		await expect(page).toHaveURL(/\/you\/account$/);
		await expect(page.locator('[data-screen="G-31"] .setr').filter({ hasText: en.join.login.password })).toContainText(
			a.pwSet
		);
		// AT-10: one PUT carries it; no URL, no other body, no storage.
		const carrying = seen.filter((s) => s.includes(PW));
		expect(carrying).toHaveLength(1);
		expect(carrying[0]).toMatch(/^PUT \S+\/api\/me\/password /);
		const stored = await page.evaluate(
			() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })
		);
		expect(stored).not.toContain(PW);
	});

	test('G-32-AT-07, AT-11, AT-12, AT-13, AT-SET-27: Username in its row with the current password; change signs the other phone out', async ({
		world,
		browser
	}) => {
		const page = await keptSam(world);
		const name = uniq();
		expect((await page.request.put('/api/me/password', { data: { username: name, password: PW } })).status()).toBe(200);
		// Another phone logs in as Sam (G-04); its next request is the join as that phone.
		const loggedIn = async (username: string, password: string) => {
			const ctx = await browser.newContext({ baseURL: world.baseURL });
			expect((await ctx.request.post('/api/account/login', { data: { username, password } })).status()).toBe(200);
			return ctx;
		};
		const other = await loggedIn(name, PW);
		const join = (ctx: Pick<typeof other, 'request'>) =>
			ctx.request.post('/api/join', { data: returningData(world.code) }).then((r) => r.status());
		// The other phone is signed in before the change: it joins as Sam. A person sits in the room once, so that
		// takes the seat from this phone, which logs in and comes back the same way.
		expect(await join(other)).toBe(200);
		expect((await page.request.post('/api/account/login', { data: { username: name, password: PW } })).status()).toBe(
			200
		);
		expect(await join(page)).toBe(200);
		const sent: string[] = [];
		page.on('request', (r) => sent.push(`${r.method()} ${r.url()} ${r.postData() ?? ''}`));
		await page.goto('/you/account');
		await expect(page.locator('[data-screen="G-31"] h1')).toBeFocused({ timeout: 15_000 });
		// AT-11, AT-SET-27: Username shows the username; a tap edits it in its row, with the current password under it.
		await expect(userRow(page)).toContainText(name);
		await userRow(page).getByRole('button').click();
		const field = userRow(page).getByLabel(u.label, { exact: true });
		const current = userRow(page).getByLabel(u.current, { exact: true });
		await expect(field).toBeFocused();
		await expect(field).toHaveValue(name);
		await page.screenshot({ path: test.info().outputPath('g31-username-p390.png') });
		// Esc puts the row back unchanged, with focus on it.
		await page.keyboard.press('Escape');
		await expect(userRow(page).getByRole('button')).toBeFocused();
		// AT-12: "ab" is refused here with no request; taken; a wrong current password.
		await userRow(page).getByRole('button').click();
		let puts = 0;
		page.on('request', (r) => r.method() === 'PUT' && r.url().includes('/api/me/password') && puts++);
		await field.fill('ab');
		await userRow(page).getByRole('button', { name: en.you.name.save }).click();
		await expect(userRow(page).getByRole('alert')).toHaveText(u.invalid);
		expect(puts).toBe(0);
		const taker = await keptSam(world, 'Bo');
		const takenName = uniq() + 'b';
		expect(
			(await taker.request.put('/api/me/password', { data: { username: takenName, password: PW } })).status()
		).toBe(200);
		await field.fill(takenName);
		await current.fill(PW);
		await userRow(page).getByRole('button', { name: en.you.name.save }).click();
		await expect(userRow(page).getByRole('alert')).toHaveText(u.taken);
		await field.fill(name + 'x');
		await current.fill('not it at all');
		await userRow(page).getByRole('button', { name: en.you.name.save }).click();
		await expect(userRow(page).getByRole('alert')).toHaveText(u.wrongPassword);
		await expect(current).toBeFocused();
		await expect(current).toHaveValue('');
		await page.screenshot({ path: test.info().outputPath('g31-username-wrong-p390.png') });
		// AT-13: right this time; the toast, and the row shows the new name.
		await current.fill(PW);
		await current.press('Enter');
		await expect(toastSaying(page, u.done)).toBeVisible();
		await expect(userRow(page)).toContainText(name + 'x');
		await expect(userRow(page).getByRole('button')).toBeFocused();
		// AT-07: change the password on its page; the other phone is signed out.
		const NEXT = 'a new song 2026';
		await openPage(page);
		await fill(page, { [u.current]: PW, [NEW]: NEXT, [p.pw2]: NEXT });
		await save(page);
		await expect(toastSaying(page, p.doneChange)).toBeVisible();
		await expect(page).toHaveURL(/\/you\/account$/);
		expect(await join(other)).toBe(401);
		// AT-10 for the username save (the current password) and the change (both): only those PUTs carry them.
		const carrying = (secret: string) => sent.filter((s) => s.includes(secret));
		for (const s of [...carrying(PW), ...carrying(NEXT)]) expect(s).toMatch(/^PUT \S+\/api\/me\/password /);
		// The taken-name try and the right username save, then the change.
		expect(carrying(PW)).toHaveLength(3);
		expect(carrying(NEXT)).toHaveLength(1);
		const stored = await page.evaluate(
			() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })
		);
		expect(stored).not.toContain(PW);
		expect(stored).not.toContain(NEXT);
		// The control: a phone that logs in with the new password joins.
		const fresh = await loggedIn(name + 'x', NEXT);
		expect(await join(fresh)).toBe(200);
		await other.close();
		await fresh.close();
	});

	test('G-32-AT-09, offline, too many tries: nothing moves at rest; offline Save waits; a 429 says so on the plate', async ({
		world
	}) => {
		const page = await keptSam(world);
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/you/account');
		await openPage(page);
		const running = await page.evaluate(() =>
			document
				.getAnimations()
				.filter((x) => x.playState === 'running' && Number(x.effect?.getTiming().duration) > 1)
				.map((x) => {
					const t = (x.effect as KeyframeEffect | null)?.target as Element | null;
					return `${(x as CSSAnimation).animationName ?? x.constructor.name} on ${t?.tagName}.${t?.className}`;
				})
		);
		expect(running).toEqual([]);
		await page.route('**/api/me/password', (r) =>
			r.fulfill({ status: 429, json: { ok: false, code: 'rate_limited', retryable: true } })
		);
		await fill(page, { [u.label]: uniq(), [NEW]: PW, [p.pw2]: PW });
		await save(page);
		await expect(form(page).getByRole('alert')).toContainText(en.errors.rate_limited);
		await page.context().setOffline(true);
		const button = form(page).getByRole('button', { name: en.you.name.save });
		await expect(button).toHaveAttribute('aria-disabled', 'true', { timeout: 15_000 });
		// S-01 §6 (#4983): the tap's toast is its reason, with no line beside it.
		await expect(button).toHaveAccessibleDescription(en.state.conn.tapToast);
		await page.context().setOffline(false);
	});
});
