// G-04 Join: log in on this phone, on `vite dev` with the fixture door (D-32): the sheet over Welcome back
// (`?state=returning`) and over G-01's refused That's me, cold at `/join/{code}/login`, its plates, keyboard, history,
// reduced motion, and a real login with a saved account that joins and lands on Discover.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { activeRoomCode, joinData } from '../playwright/world/join';

let gallery: Gallery;
let code = '';
test.beforeAll(async () => {
	test.setTimeout(180_000);
	process.env.ENCORE_FIXTURES = '1';
	gallery = await startGallery('/components/enc/frame');
	code = await activeRoomCode(gallery.baseURL);
});
test.afterAll(async () => gallery?.stop());
// The sheet is the phone's: on the canvas G-04 is the solo page (ENC-NGW-011, flow/wide-solo.spec.ts).
test.use({ viewport: { width: 390, height: 844 } });

const SHEET = '[data-screen="G-04"]';
const RETURNING = '?at=arrive&state=returning';

async function welcome(page: Page, q = RETURNING) {
	await page.goto(`${gallery.baseURL}/join/${code}${q}`);
	await expect(page.locator('[data-screen="G-03"] h1')).toBeFocused({ timeout: 30_000 });
}
// G-03's Log in, not the sheet's own.
const loginButton = (page: Page) =>
	page.locator('[data-screen="G-03"]').getByRole('button', { name: 'Log in', exact: true });
/** Opens the sheet from Welcome back and waits for its own focus on the title, so a field filled next keeps focus. */
async function openLogin(page: Page) {
	await loginButton(page).click();
	await expect(page.locator(SHEET).getByRole('heading', { level: 2 })).toBeFocused();
}

test('G-04-AT-01: at 320 cold, Log in is in view; the body scrolls, the footer does not', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto(`${gallery.baseURL}/join/${code}/login${RETURNING}`);
	const sheet = page.locator(SHEET);
	await expect(sheet.getByRole('heading', { level: 2, name: 'Log in on this phone' })).toBeFocused({
		timeout: 30_000
	});
	await expect(sheet.locator('#login-name')).toHaveValue('Sam');
	await expect(sheet.getByRole('button', { name: 'Log in' })).toBeInViewport({ ratio: 1 });
	expect(new URL(page.url()).pathname).toBe(`/join/${code}/login`);
	const foot = sheet.locator('[data-region="sheet-foot"]');
	await sheet.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
	const before = await foot.boundingBox();
	await sheet.locator('[data-region="sheet-body"]').evaluate((b) => b.scrollBy(0, 400));
	expect((await foot.boundingBox())?.y).toBe(before?.y);
	// Cold, the sheet is on the page's own entry: closing it leaves `/join/{code}` with no extra entry.
	const entries = await page.evaluate(() => history.length);
	await page.keyboard.press('Escape');
	await expect(sheet).toHaveCount(0);
	expect(new URL(page.url()).pathname).toBe(`/join/${code}`);
	expect(await page.evaluate(() => history.length)).toBe(entries);
});

test('G-04-AT-03, AT-06: open from Welcome back, focus on the title, Tab stays inside, Escape returns to the button; Back closes, Forward reopens', async ({
	page
}) => {
	await welcome(page);
	await page.keyboard.press('Tab');
	await page.keyboard.press('Tab');
	await page.keyboard.press('Tab');
	await expect(loginButton(page)).toBeFocused();
	await page.keyboard.press('Enter');
	const sheet = page.locator(SHEET);
	await expect(sheet.getByRole('heading', { level: 2 })).toBeFocused();
	expect(new URL(page.url()).pathname).toBe(`/join/${code}/login`);
	await expect(sheet.locator('#login-name')).toHaveValue('Sam');
	for (let i = 0; i < 6; i++) {
		await page.keyboard.press('Tab');
		expect(await page.evaluate(() => !!document.activeElement?.closest('[data-screen="G-04"]'))).toBe(true);
	}
	await page.keyboard.press('Escape');
	await expect(sheet).toHaveCount(0);
	await expect(loginButton(page)).toBeFocused();
	expect(new URL(page.url()).pathname).toBe(`/join/${code}`);

	await loginButton(page).click();
	await expect(sheet).toBeVisible();
	await page.goBack();
	await expect(sheet).toHaveCount(0);
	expect(new URL(page.url()).pathname).toBe(`/join/${code}`);
	await page.goForward();
	await expect(sheet).toBeVisible();
});

test('G-04-AT-05: ?state=login-error and login-locked show their plates; offline, Log in waits with its reason', async ({
	page
}) => {
	await welcome(page, `${RETURNING},login-error`);
	await openLogin(page);
	const sheet = page.locator(SHEET);
	await expect(sheet.locator('[data-plate="error"]')).toContainText('Wrong name or password');
	await expect(sheet.locator('#login-pw')).toHaveAttribute('aria-invalid', 'true');

	await welcome(page, `${RETURNING},login-locked`);
	await openLogin(page);
	await expect(sheet.locator('[data-plate="error"]')).toContainText('Too many tries. Wait a minute.');

	await welcome(page);
	await openLogin(page);
	await sheet.locator('#login-pw').fill('anything at all');
	await page.context().setOffline(true);
	// Lean §3.6b P3: the banner is the only reason shown; Log in dims and toasts it on a tap.
	const cta = sheet.getByRole('button', { name: 'Log in' });
	await expect(cta).toHaveAttribute('aria-disabled', 'true', { timeout: 10_000 });
	const reason = (await cta.getAttribute('aria-describedby'))!.split(' ').pop()!;
	await expect(page.locator(`[id="${reason}"]`)).toBeHidden();
	await expect(page.locator(`[id="${reason}"]`)).toHaveText('Reconnecting… try again in a moment');
	// Forced: Playwright counts aria-disabled as disabled; a finger isn't stopped. A forced tap skips the wait for a
	// still target, so it waits for the sheet's rise to end with Log in on screen (#5450).
	await expect(cta).toBeInViewport({ ratio: 1 });
	await cta.click({ force: true });
	await expect(page.locator('[data-region="toast"]')).toContainText('Reconnecting… try again in a moment');
	await page.context().setOffline(false);
});

test('G-04 (G-01 §6): a refused That’s me opens the sheet with the typed name', async ({ page, browser }) => {
	// Robin joins on another phone, so this one's "Robin" clashes and its That's me is refused (401).
	const other = await browser.newContext({ baseURL: gallery.baseURL });
	expect((await other.request.post('/api/join', { data: joinData(code, 'Robin', 3) })).ok()).toBe(true);
	await other.close();
	await page.goto(`${gallery.baseURL}/join/${code}`);
	const field = page.locator('#join-name');
	await expect(field).toBeFocused({ timeout: 30_000 });
	await field.fill('Robin');
	await page.getByRole('button', { name: "That's me" }).click();
	const sheet = page.locator(SHEET);
	await expect(sheet.getByRole('heading', { level: 2 })).toBeFocused();
	await expect(sheet.locator('#login-name')).toHaveValue('Robin');
});

test('G-04: a login that gets no answer at all says it couldn’t save, and Log in can go again', async ({ page }) => {
	await page.route('**/api/account/login', (r) => r.abort('connectionreset'));
	await welcome(page);
	await openLogin(page);
	const sheet = page.locator(SHEET);
	await sheet.locator('#login-pw').fill('lantern-maple-42');
	await sheet.getByRole('button', { name: 'Log in' }).click();
	await expect(sheet.locator('[data-plate="error"]')).toHaveText("Couldn't save · Try again");
	await expect(sheet.getByRole('button', { name: 'Log in' })).toBeEnabled();
});

test('G-04-AT-07: with reduced motion the sheet is in place on its first frame', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await welcome(page);
	await loginButton(page).click();
	// Read as soon as the sheet is in the page, not before: the click returns before it mounts.
	await expect(page.locator(SHEET)).toBeAttached();
	const running = await page.evaluate(
		() =>
			document
				.querySelector('[data-screen="G-04"]')!
				.getAnimations({ subtree: true })
				.filter((a) => a.playState === 'running').length
	);
	expect(running).toBe(0);
});

test('G-04 §6, AT-03: a wrong password clears and refocuses it; the right one closes the sheet, joins as returning, toasts, and Back skips the sheet and the moment', async ({
	page
}) => {
	// shortcut: the login and join answers are stubbed. A saved account needs a kept person, who must have sung, and
	// `vite dev` serves no socket to join with; the server side is covered by accounts.test.ts (AT-08 there).
	await page.route('**/api/account/login', (r) => {
		const ok = (r.request().postDataJSON() as { password: string }).password === 'lantern-maple-42';
		return r.fulfill(
			ok
				? { json: { ok: true, data: { person: { name: 'Robin', slot: 3 } } } }
				: { status: 401, json: { ok: false, code: 'bad_login' } }
		);
	});
	const joins: { body: unknown; at: string }[] = [];
	await page.route('**/api/join', (r) => {
		joins.push({ body: r.request().postDataJSON(), at: new URL(page.url()).pathname });
		return r.fulfill({ json: { ok: true, data: {} } });
	});

	await page.goto(`${gallery.baseURL}/join`);
	await welcome(page);
	await openLogin(page);
	const sheet = page.locator(SHEET);
	await sheet.locator('#login-name').fill('robin');
	await sheet.locator('#login-pw').fill('not-the-password');
	await sheet.locator('#login-pw').press('Enter');
	await expect(sheet.locator('[data-plate="error"]')).toContainText('Wrong name or password');
	await expect(sheet.locator('#login-pw')).toHaveValue('');
	await expect(sheet.locator('#login-pw')).toBeFocused();

	await sheet.locator('#login-pw').fill('lantern-maple-42');
	await sheet.getByRole('button', { name: 'Log in' }).click();
	await expect(
		page.locator('[data-region="toast"]').getByText('Logged in as Robin. Your playlists are here.')
	).toBeVisible({
		timeout: 10_000
	});
	expect(joins).toHaveLength(1);
	expect(joins[0]!.body).toMatchObject({ code, returning: true });
	// The sheet's entry was gone before the join, so the join's replace takes the moment's entry.
	expect(joins[0]!.at).toBe(`/join/${code}`);
	await expect(page).not.toHaveURL(/\/join\//, { timeout: 15_000 });
	await page.goBack();
	await expect(page).toHaveURL(/\/join(\?|$)/);
});
