// ENC-YOU-132 (G-32 Set or change password; D-34, DL-BLD-42): the sheet over G-31 on a real build, previewed
// (DL-BLD-58), through the real D-34 routes: set (a username and the password twice), change (the current password,
// other phones signed out), the Username sheet, the checks, the keyboard, reduced motion, 320 × 130 % and quality().
// shortcut: `?state=kept` / `state=login` are reached through the real routes (Keep on, a first save), and AT-04's
// parity pairs run once the parity harness joins a phone.
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import { quality, watchQuality } from '../../../parity/quality';
import { returningData } from '../../world/join';
import { toastSaying } from '../../world/toast';

const p = en.you.password;
const u = en.you.username;
const a = en.you.account;
const SHEET = '[data-screen="G-32"][data-region="sheet"]';
const UN_SHEET = '[data-screen="G-32"][data-region="username-sheet"]';
const PW = 'singalong42';

/** Sam, kept on this phone, on G-31. */
async function keptSam(world: World, name = 'Sam'): Promise<Page> {
	const page = await world.openPhone(name);
	expect((await page.request.post('/api/me/keep')).status()).toBe(200);
	await page.goto('/you/account');
	await expect(page.locator('[data-screen="G-31"] h1')).toHaveText(a.title);
	return page;
}
const openSheet = async (page: Page, row: string) => {
	await page
		.locator('[data-screen="G-31"]')
		.getByRole('link', { name: new RegExp(row) })
		.click();
	await expect(page.locator(SHEET)).toBeVisible();
};
const sheet = (page: Page) => page.locator(SHEET);
const fill = async (page: Page, fields: Record<string, string>) => {
	for (const [label, value] of Object.entries(fields)) await sheet(page).getByLabel(label, { exact: true }).fill(value);
};
const save = (page: Page) => sheet(page).getByRole('button', { name: p.save }).click();
const uniq = () => `sam${Date.now().toString(36)}`;

test.describe('previewed', () => {
	test('G-32-AT-01, AT-02, AT-03: Save in view at 320 × 130 %; quality() at four widths × 100 and 130 %; the URL, Back and Forward', async ({
		world
	}) => {
		const page = await keptSam(world);
		await watchQuality(page);
		for (const [width, height] of [
			[320, 640],
			[390, 844],
			[768, 1024],
			[1280, 800]
		] as const)
			for (const big of [false, true]) {
				await page.setViewportSize({ width, height });
				await page.goto('/you/account');
				await page.evaluate((on) => {
					if (on) document.documentElement.dataset.text = '130';
					else delete document.documentElement.dataset.text;
				}, big);
				await openSheet(page, a.loginElsewhere);
				if (width === 320 && big) {
					await expect(sheet(page).getByRole('button', { name: p.save })).toBeInViewport({ ratio: 1 });
					await page.screenshot({ path: test.info().outputPath('g32-set-p320-t130.png') });
				}
				if (width === 1280 && !big) await page.screenshot({ path: test.info().outputPath('g32-set-w1280.png') });
				const opts = width >= 1024 ? { encoreAllowed: ['Encore'] } : {};
				expect(await quality(page, opts), `${width} at ${big ? 130 : 100} %`).toEqual([]);
				// C5: no field under 16 px.
				for (const size of await sheet(page)
					.locator('input')
					.evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).fontSize))))
					expect(size).toBeGreaterThanOrEqual(16);
				await page.keyboard.press('Escape');
				await expect(sheet(page)).toHaveCount(0);
			}
		// AT-03: the sheet's own URL; Back closes it on /you/account; Forward reopens it, its fields empty.
		await page.setViewportSize({ width: 390, height: 844 });
		await openSheet(page, a.loginElsewhere);
		await expect(page).toHaveURL(/\/you\/account\/password$/);
		await fill(page, { [en.join.login.password]: 'typed' });
		await page.goBack();
		await expect(page).toHaveURL(/\/you\/account$/);
		await expect(sheet(page)).toHaveCount(0);
		await page.goForward();
		await expect(sheet(page)).toBeVisible();
		await expect(sheet(page).getByLabel(en.join.login.password, { exact: true })).toHaveValue('');
		// A cold load opens it over G-31.
		await page.goto('/you/account/password');
		await expect(sheet(page)).toBeVisible();
		await expect(page.locator('[data-screen="G-31"]')).toBeVisible();
	});

	test('G-32-AT-05, AT-06, AT-08, AT-10: the checks; set: one PUT, the toast, G-31 says Set; focus and Enter; the password goes nowhere else', async ({
		world
	}) => {
		const page = await keptSam(world);
		const seen: string[] = [];
		page.on('request', (r) => seen.push(`${r.method()} ${r.url()} ${r.postData() ?? ''}`));
		await openSheet(page, a.loginElsewhere);
		// AT-08: the title first, then ×, the fields in order, Save.
		await expect(sheet(page).getByRole('heading', { name: p.titleSet })).toBeFocused();
		await page.screenshot({ path: test.info().outputPath('g32-set-p390.png') });
		const order: string[] = [];
		for (let i = 0; i < 5; i++) {
			await page.keyboard.press('Tab');
			order.push(await page.evaluate(() => document.activeElement?.id || (document.activeElement?.textContent ?? '')));
		}
		expect(order.slice(1, 4)).toEqual(['un', 'pw1', 'pw2']);
		expect(order[4]).toContain(p.save);
		// AT-05: too short, then don't match; Password focused each time; nothing sent.
		const name = uniq();
		await fill(page, { [u.label]: name, [en.join.login.password]: 'abc', [p.pw2]: 'abc' });
		await save(page);
		const plate = sheet(page).getByRole('alert');
		await expect(plate).toContainText(p.shortTitle);
		await expect(plate).toContainText('Use 8 letters or more.');
		await expect(sheet(page).getByLabel(en.join.login.password, { exact: true })).toBeFocused();
		// #5362: a screen reader hears it with Password, and it is in view, not under the sheet's footer.
		await expect(sheet(page).getByLabel(en.join.login.password, { exact: true })).toHaveAccessibleDescription(
			new RegExp(p.shortTitle)
		);
		await expect(plate).toBeInViewport({ ratio: 1 });
		await page.screenshot({ path: test.info().outputPath('g32-short-p390.png') });
		await fill(page, { [en.join.login.password]: 'abcdefgh', [p.pw2]: 'abcdefgx' });
		await save(page);
		await expect(plate).toContainText(p.matchTitle);
		await expect(sheet(page).getByLabel(en.join.login.password, { exact: true })).toBeFocused();
		// #5362 at 320 and 130 %, where the footer hid it: the plate is scrolled into view.
		const size = page.viewportSize()!;
		await page.setViewportSize({ width: 320, height: 568 });
		await page.evaluate(() => (document.documentElement.dataset.text = '130'));
		await fill(page, { [en.join.login.password]: 'abc', [p.pw2]: 'abc' });
		await save(page);
		await expect(plate).toContainText(p.shortTitle);
		await expect(plate).toBeInViewport({ ratio: 1 });
		await page.screenshot({ path: test.info().outputPath('g32-short-p320-t130.png') });
		await page.evaluate(() => delete document.documentElement.dataset.text);
		await page.setViewportSize(size);
		expect(seen.filter((s) => s.includes('/api/me/password'))).toHaveLength(0);
		// AT-06 with AT-08's Enter: valid twice, Enter in Type it again saves.
		await fill(page, { [en.join.login.password]: PW, [p.pw2]: PW });
		await sheet(page).getByLabel(p.pw2, { exact: true }).press('Enter');
		// The username just set, not the display name (the #4980 ruling on G-32).
		await expect(toastSaying(page, p.doneSet(name))).toBeVisible();
		await expect(sheet(page)).toHaveCount(0);
		await expect(page).toHaveURL(/\/you\/account$/);
		const change = page.locator('[data-screen="G-31"]').getByRole('link', { name: new RegExp(a.changePw) });
		await expect(change).toContainText(a.changePwHint);
		// AT-10: one PUT carries it; no URL, no other body, no storage.
		const carrying = seen.filter((s) => s.includes(PW));
		expect(carrying).toHaveLength(1);
		expect(carrying[0]).toMatch(/^PUT \S+\/api\/me\/password /);
		const stored = await page.evaluate(
			() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })
		);
		expect(stored).not.toContain(PW);
	});

	test('G-32-AT-07, AT-11, AT-12, AT-13: change signs the other phone out; the Username row and its sheet', async ({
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
		// Every request this page sends from here: where the passwords go (AT-10, for the change and username saves).
		const sent: string[] = [];
		page.on('request', (r) => sent.push(`${r.method()} ${r.url()} ${r.postData() ?? ''}`));
		await page.goto('/you/account');
		await openSheet(page, a.changePw);
		await expect(sheet(page).getByRole('heading', { name: en.you.account.changePw })).toBeVisible();
		// AT-11: the Username row shows the username; Change opens its sheet on the same URL; Back returns here.
		const row = sheet(page).locator('[data-region="username-row"]');
		await expect(row).toContainText(name);
		await page.screenshot({ path: test.info().outputPath('g32-change-p390.png') });
		// #5363: the password sheet's fields and labels, the same in the Username sheet.
		const look = (field: ReturnType<Page['locator']>) =>
			field.evaluate((el) => {
				const label = (el as HTMLInputElement).labels?.[0];
				const css = getComputedStyle(el);
				return [css.height, css.borderRadius, css.fontWeight, label ? getComputedStyle(label).fontSize : ''];
			});
		const pwLook = await look(sheet(page).getByLabel(u.current, { exact: true }));
		await row.getByRole('link').click();
		const un = page.locator(UN_SHEET);
		await expect(un).toBeVisible();
		await expect(page).toHaveURL(/\/you\/account\/password$/);
		expect(await look(un.getByLabel(u.current, { exact: true }))).toEqual(pwLook);
		await page.goBack();
		await expect(un).toHaveCount(0);
		await expect(sheet(page)).toBeVisible();
		// #5369 nit 2: back from the Username sheet, focus is on the row that opened it.
		await expect(row.getByRole('link')).toBeFocused();
		// AT-12: "ab" is refused here with no request; the count; taken; a wrong current password.
		await row.getByRole('link').click();
		let puts = 0;
		page.on('request', (r) => r.method() === 'PUT' && r.url().includes('/api/me/password') && puts++);
		await un.getByLabel(u.label, { exact: true }).fill('ab');
		await expect(un).toContainText('2/24');
		// The count is read with the field, never as a live region (no announcement as it changes).
		await expect(un.getByLabel(u.label, { exact: true })).toHaveAccessibleDescription(/2\/24/);
		await expect(un.locator('[aria-live]')).toHaveCount(0);
		await un.getByRole('button', { name: en.you.name.save }).click();
		await expect(un).toContainText(u.invalid);
		expect(puts).toBe(0);
		const taker = await keptSam(world, 'Bo');
		const takenName = uniq() + 'b';
		expect(
			(await taker.request.put('/api/me/password', { data: { username: takenName, password: PW } })).status()
		).toBe(200);
		await un.getByLabel(u.label, { exact: true }).fill(takenName);
		await un.getByLabel(u.current, { exact: true }).fill(PW);
		await un.getByRole('button', { name: en.you.name.save }).click();
		await expect(un).toContainText(u.taken);
		await un.getByLabel(u.label, { exact: true }).fill(name + 'x');
		await un.getByLabel(u.current, { exact: true }).fill('not it at all');
		await un.getByRole('button', { name: en.you.name.save }).click();
		await expect(un).toContainText(u.wrongPassword);
		await expect(un.getByLabel(u.current, { exact: true })).toBeFocused();
		await page.screenshot({ path: test.info().outputPath('g32-username-wrong-p390.png') });
		// AT-13: right this time; the toast, back on the password sheet with the new name.
		await un.getByLabel(u.current, { exact: true }).fill(PW);
		await un.getByRole('button', { name: en.you.name.save }).click();
		await expect(toastSaying(page, u.done)).toBeVisible();
		await expect(un).toHaveCount(0);
		await expect(row).toContainText(name + 'x');
		// AT-07: change the password; the other phone is signed out.
		const NEW = 'a new song 2026';
		await fill(page, { [u.current]: PW, [en.join.login.password]: NEW, [p.pw2]: NEW });
		// Username changed's toast sits at the top, clear of Save (#2767).
		await save(page);
		await expect(toastSaying(page, p.doneChange)).toBeVisible();
		expect(await join(other)).toBe(401);
		// AT-10 for the username save (the current password) and the change (both): only those PUTs carry them.
		const carrying = (secret: string) => sent.filter((s) => s.includes(secret));
		for (const s of [...carrying(PW), ...carrying(NEW)]) expect(s).toMatch(/^PUT \S+\/api\/me\/password /);
		// The taken-name try and the right username save, then the change.
		expect(carrying(PW)).toHaveLength(3);
		expect(carrying(NEW)).toHaveLength(1);
		const stored = await page.evaluate(
			() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })
		);
		expect(stored).not.toContain(PW);
		expect(stored).not.toContain(NEW);
		// The control: a phone that logs in with the new password joins.
		const fresh = await loggedIn(name + 'x', NEW);
		expect(await join(fresh)).toBe(200);
		await other.close();
		await fresh.close();
	});

	test('G-32-AT-09, offline, too many tries: nothing moves at rest; offline Save waits; a 429 says so on the plate', async ({
		world
	}) => {
		const page = await keptSam(world);
		// Reduced motion from the page's load, as a phone set that way has it; set after, it catches G-31's Keep
		// switch already moving under the sheet.
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/you/account');
		await openSheet(page, a.loginElsewhere);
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
		await fill(page, { [u.label]: uniq(), [en.join.login.password]: PW, [p.pw2]: PW });
		await save(page);
		await expect(sheet(page).getByRole('alert')).toContainText(en.errors.rate_limited);
		await page.context().setOffline(true);
		const button = sheet(page).getByRole('button', { name: p.save });
		await expect(button).toBeDisabled({ timeout: 15_000 });
		// S-01 §6 (#4983): the tap's toast is its reason, with no line beside it.
		await expect(button).toHaveAccessibleDescription(en.state.conn.tapToast);
		await page.context().setOffline(false);
	});

	test("G-31 (the #2712 review): a rate-limited Sign out other phones says Too many tries, not Couldn't save", async ({
		world
	}) => {
		const page = await keptSam(world);
		expect((await page.request.put('/api/me/password', { data: { username: uniq(), password: PW } })).status()).toBe(
			200
		);
		await page.goto('/you/account');
		await page.route('**/api/me/sessions/others', (r) =>
			r.fulfill({ status: 429, json: { ok: false, code: 'rate_limited', retryable: true } })
		);
		await page
			.locator('[data-screen="G-31"]')
			.getByRole('button', { name: new RegExp(a.signOut) })
			.click();
		const confirm = page.getByRole('alertdialog', { name: a.signOutConfirm.title });
		await confirm.getByRole('button', { name: a.signOutConfirm.yes }).click();
		await expect(confirm.getByRole('alert')).toHaveText(en.errors.rate_limited);
		await expect(confirm).not.toContainText(en.state.couldntSave);
	});
});
