// ENC-YOU-136 (G-36 Help and about; AR-03, AR-32, AR-38, D-19): /you/help on a real build, previewed (DL-BLD-58): the
// three disclosures, the version and the room code, and The box's admin door as a shallow sheet whose Open the admin
// area is a full load of /admin.
// shortcut: AT-04's parity pairs run once G-29's switch PR serves /you unpreviewed; AT-05's code rotation is D-19's
// own probes, so this checks the room's code as the phone holds it.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { TEST_HOST_KEY } from '../../world/core';
import { en } from '$lib/copy/en';
import { quality, watchQuality } from '../../../parity/quality';

const h = en.you.help;
const G36 = '[data-screen="G-36"]';
const DOOR = '[data-region="admin-door"]';
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`g36-${name}.png`) });
const adminRow = (page: Page) => page.locator(`${G36} [data-row="admin"] a`);

// #4125: once a login is an admin's, core names them on every phone, so the row's value and the door say Sam.
test("a box with an admin login names them: the row's value and the door say Sam", async ({ world, playwright }) => {
	const sam = await world.openPhone('Sam');
	expect((await sam.request.post('/api/me/keep')).ok()).toBe(true);
	const login = await sam.request.put('/api/me/password', { data: { username: 'sam', password: 'moon river 77' } });
	expect(login.ok()).toBe(true);
	const desk = await playwright.request.newContext({ baseURL: world.baseURL });
	try {
		expect((await desk.post('/api/admin/session', { data: { key: TEST_HOST_KEY } })).ok()).toBe(true);
		const list = (await (await desk.get('/api/admin/accounts')).json()) as {
			data: { items: { personId: string; name: string }[] };
		};
		const id = list.data.items.find((r) => r.name === 'Sam')!.personId;
		expect((await desk.put(`/api/admin/accounts/${id}/admin`, { data: { on: true } })).ok()).toBe(true);
	} finally {
		await desk.dispose();
	}

	const page = await world.openPhone('Maya');
	for (const [width, height] of [
		[390, 844],
		[320, 640]
	] as const) {
		await page.setViewportSize({ width, height });
		await page.goto('/you/help');
		await expect(page.locator(`${G36} [data-row="admin"]`)).toContainText('Sam');
		// At 320 the admin row sits under the now bar until the page scrolls.
		await adminRow(page).evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
		await shot(page, `named-p${width}`);
		await adminRow(page).click();
		await expect(page.locator(`${DOOR} h3`)).toContainText('For Sam');
		await shot(page, `named-door-p${width}`);
		await page.keyboard.press('Escape');
		await expect(page.locator(DOOR)).toHaveCount(0);
	}
});

test.describe('previewed', () => {
	test('G-36-AT-01, AT-02: at 320 × 130 % the door opens with Open the admin area in view; quality() and the copy, closed and open', async ({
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
				await page.goto('/you/help');
				await expect(page.locator(`${G36} h1`)).toHaveText(h.title);
				await page.evaluate((big) => {
					if (big) document.documentElement.dataset.text = '130';
					else delete document.documentElement.dataset.text;
				}, text);
				const opts = width >= 1024 ? { encoreAllowed: ['Encore'] } : {};
				expect(await quality(page, opts), `${width} at ${text ? 130 : 100} %, closed`).toEqual([]);
				if (width === 390 && !text) await shot(page, 'p390');
				await adminRow(page).click();
				await expect(page.locator(DOOR)).toBeVisible();
				if (width === 320 && text) {
					await expect(page.getByRole('link', { name: h.openAdmin })).toBeInViewport({ ratio: 1 });
					await shot(page, 'door-p320-t130');
				}
				if (width === 390 && !text) await shot(page, 'door-p390');
				expect(await quality(page, opts), `${width} at ${text ? 130 : 100} %, open`).toEqual([]);
				// The guest text names the box, never the app, a server or its workers (R8, AR-38).
				const words = await page.locator(`${G36}, ${DOOR}`).allInnerTexts();
				expect(words.join(' ')).not.toMatch(/\b(Encore|servers?|workers?|machines?)\b/i);
				expect(words.join(' ')).toMatch(/\bthe box\b/i);
				await page.keyboard.press('Escape');
				await expect(page.locator(DOOR)).toHaveCount(0);
			}
	});

	test('G-36-AT-03, AT-05, AT-07: You → Help → the door → Back closes it → Back → You; the code; Open the admin area loads /admin', async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.goto('/you');
		await page
			.locator('[data-screen="G-29"]')
			.getByRole('link', { name: new RegExp(en.you.help.title) })
			.click();
		await expect(page).toHaveURL(/\/you\/help$/);
		// AT-05: the room's code, spaced for reading.
		const code = world.code;
		await expect(page.locator(`${G36} [data-row="room-code"]`)).toContainText(`${code.slice(0, 4)} ${code.slice(4)}`);
		await expect(page.locator(`${G36} [data-region="about"]`)).toContainText(h.version);
		await adminRow(page).click();
		await expect(page.locator(DOOR)).toBeVisible();
		// #4115: the title says whose door it is once; nothing under it repeats it or the key question.
		await expect(page.locator(DOOR).getByText(/the box's admin/i)).toHaveCount(1);
		await expect(page.locator(DOOR).getByText(h.keyQ)).toHaveCount(1);
		// The question names what the answer hands over: the box's Admin link.
		expect(h.keyQ).toMatch(/admin link/i);
		await expect(page).toHaveURL(/\/you\/help$/);
		await page.goBack();
		await expect(page.locator(DOOR)).toHaveCount(0);
		await expect(page).toHaveURL(/\/you\/help$/);
		await page.goBack();
		await expect(page).toHaveURL(/\/you$/);
		await page.goForward();
		await expect(page).toHaveURL(/\/you\/help$/);
		await expect(page.locator(DOOR)).toHaveCount(0);
		// AT-07: a document load of /admin, not a client-side navigation.
		await adminRow(page).click();
		const open = page.getByRole('link', { name: h.openAdmin });
		await expect(open).toHaveAttribute('href', '/admin');
		const doc = page.waitForRequest((r) => new URL(r.url()).pathname === '/admin' && r.resourceType() === 'document');
		await open.click();
		await doc;
	});

	test("G-36-AT-06, AT-08: Enter opens Privacy; Enter on The box's admin opens the door, its title focused; Esc puts focus back; no animation under reduced motion", async ({
		world
	}) => {
		const page = await world.openPhone('Sam');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/you/help');
		await expect(page.locator(`${G36} h1`)).toBeFocused();
		await page.keyboard.press('Tab');
		await page.keyboard.press('Tab');
		const privacy = page.locator(`${G36} details`).nth(1);
		await expect(privacy.locator('summary')).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(privacy).toHaveAttribute('open', '');
		await expect(privacy).toContainText(h.privBody);
		await shot(page, 'privacy-open');
		await page.keyboard.press('Tab');
		await page.keyboard.press('Tab');
		await expect(adminRow(page)).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(page.locator(DOOR).getByRole('heading', { name: h.adminLabel, exact: true })).toBeFocused();
		const running = await page.evaluate(
			() =>
				document.getAnimations().filter((x) => x.playState === 'running' && Number(x.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
		await page.keyboard.press('Escape');
		await expect(page.locator(DOOR)).toHaveCount(0);
		await expect(adminRow(page)).toBeFocused();
	});
});
