// ENC-JOIN-102 (G-02; D-19, D-33): Join with the room code, on a real build, previewed (DL-BLD-58).
// shortcut: no fixtures run in this build, so the `?at=arrive` parity pairs (AT-04) and quality at every size (AT-02)
// land with the fixture-backed probes; the plates' `?state=` copy is read by the page and checked here.
// shortcut: the boxes take codes as D-19 shapes them (4 letters, 2 digits), but the server still mints 6 characters
// from a mixed alphabet (contract/core/room-code.ts), so this room's own code can't be typed yet; these cases use
// spec-shaped codes, which the server answers 404, until the minting follows D-19.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';

const FIND = 'Find the party';
const form = (page: Page) => page.locator('[data-region="code-form"]');
const box = (page: Page) => form(page).locator('input');

async function openJoin(page: Page, q = '', size = { width: 390, height: 844 }) {
	await page.setViewportSize(size);
	await page.goto(`/join${q}`);
	await expect(page.locator('[data-screen="G-02"]')).toBeVisible();
}

test.describe('previewed', () => {
	test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

	test('less text: "Room code" is said once, as the heading, and names the boxes; no hint repeats the intro', async ({
		world,
		browser
	}) => {
		const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		await openJoin(page);
		const screen = page.locator('[data-screen="G-02"]');
		await expect(screen.getByText('Room code', { exact: true })).toHaveCount(1);
		await expect(screen.getByRole('heading', { name: 'Room code' })).toBeVisible();
		await expect(form(page).getByRole('group', { name: 'Room code' })).toBeVisible();
		await expect(form(page).getByText('4 letters, 2 numbers')).toHaveCount(0);
		await page.context().close();
	});

	test('G-02-AT-06, AT-09, AT-01: focus starts in the boxes, a short code says why Find waits, Enter asks the server', async ({
		world,
		browser
	}) => {
		const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		await openJoin(page, '', { width: 320, height: 640 });
		await page.evaluate(() => (document.documentElement.dataset.text = '130'));
		await expect(box(page)).toBeFocused();

		const find = page.getByRole('button', { name: FIND });
		await page.keyboard.type('man');
		await expect(find).toBeDisabled();
		const reason = await find.getAttribute('aria-describedby');
		expect(reason).toBeTruthy();
		await expect(page.locator(`[id="${reason!.split(' ').pop()}"]`)).toHaveText('Type the whole code');

		// Lower case and a space, as people type it off the TV.
		await page.keyboard.type('e 42');
		await expect(box(page)).toHaveValue('MANE42');
		await expect(find).toBeEnabled();
		await expect(find).toBeInViewport({ ratio: 1 });
		// Enter is Find: the server answers, here with no such party (a code in the server's own alphabet).
		const asked = page.waitForResponse((r) => r.url().endsWith('/api/join/MANE42'));
		await page.keyboard.press('Enter');
		expect((await asked).status()).toBe(404);
		await expect(page.getByRole('alert')).toContainText('No party with that code');
		await page.context().close();
	});

	test('G-02 §5, AT-06: a wrong code leaves the plate, read as an alert, with focus back in the boxes; an edit clears it', async ({
		world,
		browser
	}) => {
		const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
		await openJoin(page);
		await page.keyboard.type('ZZZZ99');
		await page.getByRole('button', { name: FIND }).click();
		const plate = page.getByRole('alert');
		await expect(plate).toContainText('No party with that code');
		await expect(plate).toContainText('Check the code on the TV and try again.');
		await expect(box(page)).toBeFocused();
		await expect(box(page)).toHaveAttribute('aria-describedby', 'code-err');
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
		}, 'http://encore.local/join/PINE42');
		await expect(box(page)).toHaveValue('PINE42');
		await expect(page.getByRole('button', { name: FIND })).toBeEnabled();
		await page.context().close();
	});
});
