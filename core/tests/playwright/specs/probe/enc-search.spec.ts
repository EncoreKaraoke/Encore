// C5 SEARCH FIELD AND CODE INPUT in the /components/enc gallery (02 C5, C-CODE-01, QA-08): what the field and the
// room code boxes do with real keys and pastes. Every frame, text size, phase and motion setting, axe included, is the
// `component` project's job (DS-010).
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../../world/gallery';
import { FRAMES, frameQuery, type FrameParams } from '$lib/gallery/enc/registry';

test.describe.configure({ mode: 'serial' });

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/enc');
});
test.afterAll(async () => gallery?.stop());

const C5 = 'section#C5';
const base: FrameParams = { frame: 'phone', text: 100, phase: 'peak', reduceMotion: false, section: 'C5' };
const row = (page: Page, s: string) => page.locator(`${C5} [data-state="${s}"]`);

async function open(page: Page, q: FrameParams = base) {
	await page.goto(`${gallery.baseURL}/components/enc/frame?${frameQuery(q)}`, { waitUntil: 'networkidle' });
	await page.locator(C5).waitFor();
}

test('02 C5: the door is a link to /search that looks like the field', async ({ page }) => {
	await open(page);
	// G-05's door, with Discover's own placeholder.
	const door = row(page, 'door').getByRole('link', { name: 'Search' });
	await expect(door).toHaveAttribute('href', '/search');
	const [d, f] = await Promise.all(
		['door', 'empty'].map((s) =>
			row(page, s)
				.locator('a, input')
				.first()
				.evaluate((el) => el.getBoundingClientRect().height)
		)
	);
	expect(d).toBe(f);
});

test('02 C5: typing shows the 44 px clear, which empties the field and keeps focus there', async ({ page }) => {
	await open(page);
	// G-06's field is type="search" (#5071), which the gallery draws since #5182.
	const field = row(page, 'empty').getByRole('searchbox', { name: 'Song or artist' });
	await expect(row(page, 'empty').getByRole('button', { name: 'Clear' })).toHaveCount(0);
	await field.click();
	await page.keyboard.type('valer');
	const clear = row(page, 'empty').getByRole('button', { name: 'Clear' });
	const box = (await clear.boundingBox())!;
	expect(box.width).toBeGreaterThanOrEqual(44);
	expect(box.height).toBeGreaterThanOrEqual(44);
	await clear.click();
	await expect(field).toHaveValue('');
	await expect(field).toBeFocused();
	await expect(clear).toHaveCount(0);
});

test('02 C5: text is at least 16 px (no iOS zoom); a labelled field is named by its label; the key field has no clear', async ({
	page
}) => {
	await open(page);
	for (const s of ['empty', 'labelled', 'password']) {
		const size = await row(page, s)
			.locator('input')
			.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
		expect(size, s).toBeGreaterThanOrEqual(16);
	}
	await expect(row(page, 'labelled').getByRole('textbox', { name: 'Find a song' })).toBeVisible();
	const key = row(page, 'password').getByLabel('Admin key');
	await expect(key).toHaveAttribute('type', 'password');
	await expect(key).toHaveAttribute('autocomplete', 'off');
	await expect(key).toHaveAttribute('spellcheck', 'false');
	await expect(row(page, 'password').getByRole('button')).toHaveCount(0);
	const bad = row(page, 'invalid').getByLabel('Admin key');
	await expect(bad).toHaveAttribute('aria-invalid', 'true');
	await expect(bad).toHaveAttribute('aria-describedby', 'c5-err');
});

test('C-CODE-01: typed lower case lands upper case; a letter in box 5 or 6 is ignored; Room code names the group', async ({
	page
}) => {
	await open(page);
	const group = row(page, 'code-empty').getByRole('group', { name: 'Room code' });
	const input = group.locator('input');
	await expect(input).toHaveAttribute('inputmode', 'text');
	await expect(input).toHaveAttribute('autocapitalize', 'characters');
	// #3755: "ABCD 12" is hinted one character per empty box, and a filled box drops its hint.
	const boxes = row(page, 'code-empty').locator('[data-slot="input-otp-slot"]');
	for (const [i, hint] of [...'ABCD12'].entries()) await expect(boxes.nth(i)).toHaveAttribute('data-hint', hint);
	await input.focus();
	await page.keyboard.type('pine4x2');
	await expect(input).toHaveValue('PINE42');
	await expect(row(page, 'code-empty').locator('[data-hint]')).toHaveCount(0);
	await expect(boxes).toHaveText(['P', 'I', 'N', 'E', '4', '2']);
});

test('C-CODE-01: pasting "PINE 42", "pine42" or a join URL fills PINE42', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	for (const pasted of ['PINE 42', 'pine42', 'http://encore.local/join/PINE42']) {
		await open(page);
		const input = row(page, 'code-empty').locator('input');
		await page.evaluate((text) => navigator.clipboard.writeText(text), pasted);
		await input.focus();
		await page.keyboard.press('ControlOrMeta+V');
		await expect(input, pasted).toHaveValue('PINE42');
	}
});

test('02 C5: the invalid code links its error line; the six boxes fit a 320 px phone', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: FRAMES.phone.height });
	await open(page, { ...base, text: 130 });
	const input = row(page, 'code-invalid').locator('input');
	await expect(input).toHaveAttribute('aria-invalid', 'true');
	// The error line first, then the format (R5-04).
	await expect(input).toHaveAttribute('aria-describedby', /^c5-code-err \S+$/);
	const slot = (s: string) => row(page, s).locator('[data-slot="input-otp-slot"]').first();
	const border = (s: string) => slot(s).evaluate((el) => getComputedStyle(el).borderTopColor);
	expect(await border('code-invalid')).not.toBe(await border('code-full'));
	const width = await page.evaluate(() => document.documentElement.clientWidth);
	for (const s of ['code-empty', 'code-full', 'code-invalid']) {
		const right = await row(page, s)
			.locator('[data-slot="input-otp-slot"]')
			.last()
			.evaluate((el) => el.getBoundingClientRect().right);
		expect(right, s).toBeLessThanOrEqual(width);
	}
});
