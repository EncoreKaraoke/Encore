// ENC-JOIN-102 (G-02; D-19, D-33): Join with the room code, on a real build, previewed (DL-BLD-58).
// shortcut: no fixtures run in this build, so the `?at=arrive` parity pairs (AT-04) and quality at every size (AT-02)
// land with the fixture-backed probes; the plates' `?state=` copy is read by the page and checked here. The room's own
// code (D-19's 4 letters and 2 digits since #2502) is typed off the TV as a guest would.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';
import { SEL } from '../../world/selectors';
import { toastSaying } from '../../world/toast';

const FIND = 'Find the party';
const form = (page: Page) => page.locator('[data-region="code-form"]');
const box = (page: Page) => form(page).locator('input');

async function openJoin(page: Page, q = '', size = { width: 390, height: 844 }) {
	await page.setViewportSize(size);
	await page.goto(`/join${q}`);
	await expect(page.locator('[data-screen="G-02"]')).toBeVisible();
	// Hydrated: the page focuses the boxes on mount, so keys typed from here reach them (under load they were lost).
	await expect(box(page)).toBeFocused();
}

test.describe('previewed', () => {
	test('less text: "Room code" is said once, as the heading, and names the boxes; "ABCD 12" shows the format (R5-04)', async ({
		world,
		browser
	}) => {
		const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		await openJoin(page);
		const screen = page.locator('[data-screen="G-02"]');
		await expect(screen.getByText('Room code', { exact: true })).toHaveCount(1);
		await expect(screen.getByRole('heading', { name: 'Room code' })).toBeVisible();
		await expect(form(page).getByRole('group', { name: 'Room code' })).toBeVisible();
		// One dim character in each empty box (#3734), gone from a box once it holds one.
		const slots = form(page).locator('[data-slot="input-otp-slot"]');
		const hintsOf = () => slots.evaluateAll((els) => els.map((el) => el.getAttribute('data-hint') ?? '').join(''));
		expect(await hintsOf()).toBe('ABCD12');
		await expect(form(page).locator('input')).toHaveAccessibleDescription('4 letters, then 2 numbers');
		// The box being typed into wears the whole focus ring (#3735), and it moves with the caret.
		const ring = (i: number) => slots.nth(i).evaluate((el) => getComputedStyle(el).outlineStyle);
		await expect(box(page)).toBeFocused();
		expect(await ring(0)).toBe('solid');
		const shots = process.env.G02_SHOTS;
		// The boxes with room for the ring, which sits outside them.
		const frame = async (name: string) => {
			const b = (await form(page).getByRole('group', { name: 'Room code' }).boundingBox())!;
			await page.screenshot({
				path: `${shots}/${name}`,
				clip: { x: b.x - 12, y: b.y - 12, width: b.width + 24, height: b.height + 24 }
			});
		};
		if (shots) await frame('g02-focus-empty-390.png');
		await page.keyboard.type('m');
		expect(await hintsOf()).toBe('BCD12');
		expect([await ring(0), await ring(1)]).toEqual(['none', 'solid']);
		if (shots) await frame('g02-focus-typed-390.png');
		await page.context().close();
	});

	test('G-02-AT-06, AT-09, AT-01: focus starts in the boxes, a short code says why Find waits, Enter finds the party', async ({
		world,
		browser
	}) => {
		const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		await openJoin(page, '', { width: 320, height: 640 });
		await page.evaluate(() => (document.documentElement.dataset.text = '130'));
		await expect(box(page)).toBeFocused();

		const find = page.getByRole('button', { name: FIND });
		const code = world.code;
		await page.keyboard.type(code.slice(0, 3).toLowerCase());
		await expect(find).toBeDisabled();
		const reason = await find.getAttribute('aria-describedby');
		expect(reason).toBeTruthy();
		await expect(page.locator(`[id="${reason!.split(' ').pop()}"]`)).toHaveText('Type the whole code');
		// #5234: the reason isn't drawn under Find; a tap says it in a toast (P3), and sends nothing.
		await expect(find).toHaveAttribute('aria-disabled', 'true');
		await find.click({ force: true });
		await expect(toastSaying(page, en.join.code.needCode)).toBeVisible();
		await expect(page).toHaveURL(/\/join$/);
		await box(page).focus();

		// The room's own code off the TV, in lower case and with the TV's space ("MANE 42").
		await page.keyboard.type(`${code.slice(3, 4).toLowerCase()} ${code.slice(4)}`);
		await expect(box(page)).toHaveValue(code);
		await expect(find).toBeEnabled();
		await expect(find).toBeInViewport({ ratio: 1 });
		// Enter is Find: the party answers, and its page opens.
		const asked = page.waitForResponse((r) => r.url().endsWith(`/api/join/${code}`));
		await page.keyboard.press('Enter');
		expect((await asked).status()).toBe(200);
		await expect(page).toHaveURL(new RegExp(`/join/${code}$`));
		await page.context().close();
	});

	test('G-02 §5, AT-06: a wrong code leaves the plate, read as an alert, with focus back in the boxes; an edit clears it', async ({
		world,
		browser
	}) => {
		const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		await openJoin(page);
		// D-19's shape, and not this room's.
		await page.keyboard.type(world.code === 'ZZZZ99' ? 'ZZZZ98' : 'ZZZZ99');
		await page.getByRole('button', { name: FIND }).click();
		const plate = page.getByRole('alert');
		await expect(plate).toContainText('No party with that code');
		await expect(plate).toContainText('Check the code on the TV and try again.');
		await expect(box(page)).toBeFocused();
		// The plate first, then the format (R5-04).
		await expect(box(page)).toHaveAttribute('aria-describedby', /^code-err \S+$/);
		await expect(box(page)).toHaveAccessibleDescription(/^No party with that code.*4 letters, then 2 numbers$/);
		await expect(page).toHaveURL(/\/join$/);
		await page.keyboard.press('Backspace');
		await expect(plate).toHaveCount(0);
		await page.context().close();
	});

	test('G-02-AT-05: each state shows its copy; a changed code starts with empty boxes', async ({ world, browser }) => {
		const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		await openJoin(page, '?state=code-wrong');
		await expect(page.getByRole('alert')).toContainText('No party with that code');
		await openJoin(page, '?state=code-expired');
		await expect(page.getByRole('alert')).toContainText('That code has changed');
		await expect(box(page)).toHaveValue('');
		await page.context().close();
	});

	test('G-02-AT-08: pasting the TV’s link fills the code and enables Find', async ({ world, browser }) => {
		const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		await openJoin(page);
		await box(page).evaluate((el, text) => {
			const data = new DataTransfer();
			data.setData('text/plain', text);
			el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
		}, `http://encore.local/join/${world.code}`);
		await expect(box(page)).toHaveValue(world.code);
		await expect(page.getByRole('button', { name: FIND })).toBeEnabled();
		await page.context().close();
	});

	test('G-02 §3, #4917: no Back on a cold load; from G-01’s Type the room code (a push, §6) Back returns there', async ({
		world,
		browser
	}) => {
		const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		const back = page.locator('[data-screen="G-02"]').getByRole('button', { name: en.nav.back });
		const shots = process.env.G02_SHOTS;
		await openJoin(page);
		await expect(back).toHaveCount(0);
		if (shots) await page.screenshot({ path: `${shots}/g02-cold-390.png` });
		// G-01 held at Still looking (D-32), then its main way on.
		const g01 = `/join/${encodeURIComponent(world.code)}?state=join-slow`;
		await page.goto(g01);
		await page.getByRole('button', { name: en.join.finding.typeCode }).click();
		await expect(page).toHaveURL(/\/join$/);
		await expect(back).toBeVisible();
		if (shots) await page.screenshot({ path: `${shots}/g02-pushed-390.png` });
		await back.click();
		await expect(page).toHaveURL(new RegExp(`/join/${world.code}\\?state=join-slow$`));
		// A reload of G-02 at the app's own entry after it keeps Back; the tab's first entry never gets one.
		await page.goForward();
		await page.reload();
		await expect(back).toBeVisible();
		await page.goBack();
		await page.goBack();
		await expect(page).toHaveURL(/\/join$/);
		await expect(back).toHaveCount(0);
		await page.context().close();
	});

	test('G-04, #4918 (7): Log in says nothing at rest; tapped while empty, it says why in a toast', async ({
		world,
		browser
	}) => {
		const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto(`/join/${encodeURIComponent(world.code)}/login`);
		const l = en.join.login;
		const sheet = page.getByRole('dialog', { name: l.title });
		const cta = sheet.getByRole('button', { name: l.cta });
		await expect(cta).toBeVisible();
		await expect(sheet.getByText(l.needBoth)).toBeHidden();
		await expect(cta).toHaveAttribute('aria-disabled', 'true');
		const shots = process.env.G02_SHOTS;
		if (shots) {
			await page.waitForTimeout(500);
			await page.screenshot({ path: `${shots}/g04-rest-390.png` });
		}
		// Playwright counts aria-disabled as disabled, so the tap is forced: a finger isn't stopped. A forced tap skips the
		// wait for a still target, so it waits for the sheet's rise to end with Log in on screen (#5450).
		await expect(cta).toBeInViewport({ ratio: 1 });
		await cta.click({ force: true });
		await expect(page.locator('[data-sonner-toast]', { hasText: l.needBoth })).toBeVisible();
		if (shots) {
			await page.waitForTimeout(500);
			await page.screenshot({ path: `${shots}/g04-tapped-390.png` });
		}
		await page.context().close();
	});

	test('G-04, #4916: a log in whose join is refused leaves the sheet free; opened again, × closes it', async ({
		world,
		browser
	}) => {
		// A kept guest with a login, on their own phone.
		const theo = await world.openPhone('Theo');
		expect((await theo.request.post('/api/me/keep')).ok()).toBe(true);
		const username = `theo_${Math.random().toString(36).slice(2, 8)}`;
		const password = 'moon river 77';
		expect((await theo.request.put('/api/me/password', { data: { username, password } })).ok()).toBe(true);

		const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		await page.setViewportSize({ width: 390, height: 844 });
		// Every returning join from this phone answers "not joined": the first opens G-04 (G-01 §6), and the one its log in
		// starts opens it again at once, the same sheet.
		await page.route('**/api/join', (r) =>
			r.request().method() === 'POST'
				? r.fulfill({ status: 401, json: { ok: false, code: 'not_joined', retryable: false } })
				: r.fallback()
		);
		await page.goto(`/join/${encodeURIComponent(world.code)}`);
		await page.locator(SEL.nameInput).fill('Theo');
		await page.getByRole('button', { name: en.join.name.clashMe }).click();
		const l = en.join.login;
		const sheet = page.getByRole('dialog', { name: l.title });
		await sheet.getByLabel(en.playlist.name.label).fill(username);
		await sheet.getByLabel(l.password, { exact: true }).fill(password);
		const logged = page.waitForResponse((r) => r.url().endsWith('/api/account/login'));
		await sheet.getByRole('button', { name: l.cta }).click();
		expect((await logged).status()).toBe(200);
		// Open again, and no longer "Logging in…".
		await expect(sheet.getByRole('button', { name: l.cta })).not.toHaveAttribute('aria-busy', 'true');
		await expect(sheet.getByLabel(l.password, { exact: true })).toBeEditable();
		await sheet.getByRole('button', { name: en.state.close, exact: true }).click();
		await expect(sheet).toHaveCount(0);
		await page.context().close();
	});
});
