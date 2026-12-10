// ENC-JOIN-101 (G-01; D-27, D-33, AR-30): Join with a name and a colour on a real build, previewed (DL-BLD-58), at
// this room's own `/join/{code}`.
// shortcut: no fixtures run in this build, so the `?at=arrive` parity pairs (AT-04), quality at every size (AT-02) and
// the `?state=` views (AT-05) land with the fixture-backed probes; G-02 → I'm in → Back (AT-03) is checked from a cold
// load, since G-02's boxes still take only spec-shaped codes.
import type { Browser, Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { toastSaying } from '../../world/toast';

const CTA = "I'm in";

/** A fresh phone, never joined, at this room's G-01. */
async function open(world: World, browser: Browser, size = { width: 390, height: 844 }) {
	const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
	await page.setViewportSize(size);
	const posts: string[] = [];
	page.on('request', (r) => {
		if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/join') posts.push(r.postData() ?? '');
	});
	await page.goto(`/join/${world.code}`);
	await expect(page.locator('[data-screen="G-01"]')).toBeVisible();
	return { page, posts };
}
const field = (page: Page) => page.getByLabel('Your name');

test.describe('previewed', () => {
	test('G-01-AT-06, AT-11, AT-03, AT-10: focus in the field; I’m in waits for a name; Enter joins once, no toast, and Back never shows the form', async ({
		world,
		browser
	}) => {
		const { page, posts } = await open(world, browser);
		await expect(field(page)).toBeFocused();
		const cta = page.getByRole('button', { name: CTA });
		// R5-02 (P3): dimmed but focusable; the reason shows only as a toast on a tap.
		await expect(cta).toHaveAttribute('aria-disabled', 'true');
		await expect(toastSaying(page, 'Type a name first')).toBeHidden();
		// Playwright counts aria-disabled as disabled, so the tap is forced: a finger isn't stopped.
		await cta.click({ force: true });
		await expect(page.locator('[data-region="toast"]')).toContainText('Type a name first');
		await field(page).focus();
		await page.keyboard.type('Sam');
		await expect(page.locator('[data-region="join-form"] .preview')).toContainText('Sam');
		await expect(cta).toBeEnabled();
		// #5158: the name settles the reason, so its toast goes and isn't read out again on landing.
		await expect(toastSaying(page, 'Type a name first')).toBeHidden({ timeout: 1_000 });
		await page.keyboard.press('Enter');
		await page.keyboard.press('Enter');
		// Home, G-05's Discover at `/`, as Sam.
		await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
		await expect(page.locator(SEL.discover)).toBeAttached();
		expect(
			((await page.request.get('/api/me').then((r) => r.json())) as { singer: { displayName: string } }).singer
				.displayName
		).toBe('Sam');
		expect(posts).toHaveLength(1);
		expect(JSON.parse(posts[0]!)).toMatchObject({ code: world.code, name: 'Sam' });
		await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
		await page.goBack();
		await expect(page.locator('[data-screen="G-01"]')).toHaveCount(0);
		await page.context().close();
	});

	test('G-01-AT-09: a name already here asks first; I’m someone else adds " B", focused and selected, with the toast', async ({
		world,
		browser
	}) => {
		await world.openPhone('Priya');
		const { page } = await open(world, browser);
		await field(page).fill('priya');
		await expect(page.getByText('Is that you, Priya?')).toBeVisible();
		await expect(page.getByRole('button', { name: CTA })).toBeDisabled();
		await page.getByRole('button', { name: "I'm someone else" }).click();
		await expect(field(page)).toHaveValue('priya B');
		await expect(field(page)).toBeFocused();
		expect(await field(page).evaluate((el: HTMLInputElement) => el.selectionEnd! - el.selectionStart!)).toBe(7);
		// The toast itself: the live region repeats its text (#4704).
		await expect(page.locator('[data-sonner-toast]', { hasText: 'Added a letter' })).toBeVisible();
		await expect(page.getByText('Is that you, Priya?')).toHaveCount(0);
		await expect(page.getByRole('button', { name: CTA })).toBeEnabled();
		await page.context().close();
	});

	test('#4996: a name taken since the last read asks once, at once; That’s me refused the same way opens G-04', async ({
		world,
		browser
	}) => {
		const { page } = await open(world, browser);
		// Joined between the preview's reads: every join answers that Zed is here.
		await page.route('**/api/join', (r) =>
			r.request().method() === 'POST'
				? r.fulfill({ status: 409, json: { ok: false, code: 'duplicate', retryable: false, detail: { name: 'Zed' } } })
				: r.fallback()
		);
		await field(page).fill('Zed');
		await page.getByRole('button', { name: CTA }).click();
		// The clash plate alone, not a second error plate saying the same.
		await expect(page.getByText('Is that you, Zed?')).toBeVisible();
		await expect(page.locator('[data-plate="error"]')).toHaveCount(0);
		if (process.env.G02_SHOTS) await page.screenshot({ path: `${process.env.G02_SHOTS}/g01-taken-390.png` });
		await page.getByRole('button', { name: "That's me" }).click();
		await expect(page.getByRole('dialog', { name: 'Log in on this phone' })).toBeVisible();
		await page.context().close();
	});

	test('#4996 (§7): a join whose answer never comes says so; the next tap sends it again', async ({
		world,
		browser
	}) => {
		const { page, posts } = await open(world, browser);
		await page.route('**/api/join', (r) => (r.request().method() === 'POST' ? r.abort('failed') : r.fallback()));
		await field(page).fill('Sam');
		await page.getByRole('button', { name: CTA }).click();
		await expect(page.locator('[data-plate="error"]')).toContainText("Couldn't save · Try again");
		if (process.env.G02_SHOTS) await page.screenshot({ path: `${process.env.G02_SHOTS}/g01-lost-390.png` });
		await page.unroute('**/api/join');
		await page.getByRole('button', { name: CTA }).click();
		await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
		// The same op both times (D-20), so a lost answer never makes two singers.
		expect(posts).toHaveLength(2);
		expect(JSON.parse(posts[0]!).opId).toBe(JSON.parse(posts[1]!).opId);
		await page.context().close();
	});

	test('"That’s me" from a phone that isn’t Priya’s is refused (401): G-04’s log in opens over the page with the name, and no session is held', async ({
		world,
		browser
	}) => {
		await world.openPhone('Priya');
		const { page, posts } = await open(world, browser);
		const refused = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/join');
		await field(page).fill('Priya');
		await page.getByRole('button', { name: "That's me" }).click();
		expect((await refused).status()).toBe(401);
		expect(JSON.parse(posts[0]!)).toMatchObject({ returning: true });
		expect(JSON.parse(posts[0]!)).not.toHaveProperty('name');
		const sheet = page.locator('[data-screen="G-04"]');
		await expect(sheet.locator('#login-name')).toHaveValue('Priya');
		await expect(page).toHaveURL(new RegExp(`/join/${world.code}/login$`));
		await expect(page.locator('[data-screen="G-01"]')).toBeAttached();
		const cookies = await page.context().cookies();
		expect(cookies.map((c) => c.name)).not.toContain('encore_singer');
		await page.context().close();
	});

	test('the colour view: a shallow state of this URL; its title takes focus; a pick shows in the preview; Back returns to Change colour', async ({
		world,
		browser
	}) => {
		const { page, posts } = await open(world, browser);
		await field(page).fill('Sam');
		const url = page.url();
		await page.getByRole('button', { name: 'Change colour' }).click();
		await expect(page.getByRole('heading', { name: 'Change colour, Sam' })).toBeFocused();
		expect(page.url()).toBe(url);
		const group = page.getByRole('group', { name: 'Your colour' });
		await group.getByRole('button', { name: /^Mint/ }).click();
		await expect(group.getByRole('button', { name: /^Mint/ })).toHaveAttribute('aria-pressed', 'true');
		await page.goBack();
		await expect(page.getByRole('button', { name: 'Change colour' })).toBeFocused();
		await page.getByRole('button', { name: CTA }).click();
		await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
		expect(JSON.parse(posts[0]!)).toMatchObject({ name: 'Sam', slot: 9 });
		await page.context().close();
	});

	test('G-01-AT-07 and a code no party has: nothing animates under reduced motion; /join/ZZZZ99 says so in place', async ({
		world,
		browser
	}) => {
		const { page } = await open(world, browser);
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.waitForTimeout(100);
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
		await page.goto('/join/ZZZZ99');
		await expect(page.getByRole('heading', { name: 'No party with that code' })).toBeVisible();
		await page.getByRole('button', { name: 'Type a room code' }).click();
		await expect(page).toHaveURL(/\/join$/);
		await page.context().close();
	});

	test('G-01-AT-08 (offline): the banner, never "Your place is kept"; I’m in waits, its reason linked', async ({
		world,
		browser
	}) => {
		const { page } = await open(world, browser);
		await field(page).fill('Sam');
		await page.context().setOffline(true);
		const banner = page.locator('[data-region="conn-banner"]');
		await expect(banner).toContainText('Reconnecting…', { timeout: 6_000 });
		await expect(banner).not.toContainText('Your place is kept');
		// Lean: the banner is the only reason shown; I'm in dims and says it on a tap (P3).
		const cta = page.getByRole('button', { name: CTA });
		await expect(cta).toHaveAttribute('aria-disabled', 'true');
		const reason = await cta.getAttribute('aria-describedby');
		expect(reason).toBeTruthy();
		await expect(page.locator(`[id="${reason}"]`)).toBeHidden();
		await expect(page.locator(`[id="${reason}"]`)).toHaveText('Reconnecting… try again in a moment');
		await cta.click({ force: true });
		await expect(page.locator('[data-region="toast"]')).toContainText('Reconnecting… try again in a moment');
		await page.context().setOffline(false);
		await expect(cta).not.toHaveAttribute('aria-disabled', 'true', { timeout: 15_000 });
		await page.context().close();
	});

	// The PR's frames: JOIN_SHOTS=<dir> writes them; any other run skips this.
	test('frames: the name view and the colour view at 390 and 320', async ({ world, browser }) => {
		const dir = process.env.JOIN_SHOTS;
		test.skip(!dir, 'JOIN_SHOTS not set');
		await world.openPhone('Priya');
		const { page } = await open(world, browser);
		await page.evaluate(() => document.fonts.load('900 40px "Encore Sign"').then(() => undefined));
		await field(page).fill('Sam');
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/join-390.png` });
		await field(page).fill('Priya');
		await page.waitForTimeout(200);
		await page.screenshot({ path: `${dir}/join-clash-390.png` });
		await field(page).fill('Sam');
		await page.setViewportSize({ width: 320, height: 640 });
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/join-320.png` });
		await page.getByRole('button', { name: 'Change colour' }).click();
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/colour-320.png` });
		await page.setViewportSize({ width: 390, height: 844 });
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${dir}/colour-390.png` });
		await page.context().close();
	});
});
