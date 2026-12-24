// ENC-NGF-005 in the /components/enc gallery: a touch swipe right past gesture.swipe.commit adds the song and the row
// stops swiping (AT-F-08); a shorter one snaps back, a tap opens the song and a drag never does (AT-F-09); a banned
// row, one in the line and every row offline don't move (AT-F-10); the hidden "Add to the line" adds in place
// (AT-F-11); and the first row peeks once on a touch screen, never under Reduce motion (rule 7). axe (QA-09) runs over
// the section in the `component` project.
import { test, expect, type Locator, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../../world/gallery';
import { frameQuery } from '$lib/gallery/enc/registry';

test.describe.configure({ mode: 'serial' });

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/enc');
});
test.afterAll(async () => gallery?.stop());

async function open(page: Page, reduceMotion = true) {
	await page.setViewportSize({ width: 390, height: 844 });
	const q = frameQuery({ frame: 'phone', phase: 'peak', reduceMotion, section: 'NGF-005' });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.locator('section#NGF-005').waitFor();
}

const row = (page: Page, title: string, list = 'rows') =>
	page.locator(`[data-state="${list}"] [data-song-row]`).filter({ hasText: title });
/** How far right the row's content sits now, in px. */
const shift = (r: Locator) =>
	r.evaluate((el) => new DOMMatrix(getComputedStyle(el.querySelector('.slide')!).transform).e);

/** A touch drag `fraction` of the row's width to the right, held at its end while `during` runs, then let go. */
async function swipe(r: Locator, fraction: number, during?: () => Promise<void>) {
	const b = (await r.boundingBox())!;
	const y = b.y + b.height / 2;
	const x0 = b.x + 20;
	const at = (x: number) => ({ pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: x, clientY: y });
	await r.dispatchEvent('pointerdown', at(x0));
	for (let i = 1; i <= 5; i++) await r.dispatchEvent('pointermove', at(x0 + (b.width * fraction * i) / 5));
	await during?.();
	await r.dispatchEvent('pointerup', at(x0 + b.width * fraction));
}

test('AT-F-08: a swipe past 40 % adds the song; the row shows In the line and swipes no more', async ({ page }) => {
	await open(page);
	const r = row(page, 'Waterloo');
	await expect(r).toHaveAttribute('data-status', 'ready');
	await swipe(r, 0.5);
	await expect(r).toHaveAttribute('data-status', 'added');
	await expect(r.getByText('In the line')).toBeVisible();
	await swipe(r, 0.5, async () => expect(await shift(r)).toBe(0));
	await expect(page.locator('[data-state="rows"]')).not.toHaveAttribute('data-opened', /./);
});

test('AT-F-09: a shorter swipe snaps back and adds nothing; a tap opens the song, a drag never does', async ({
	page
}) => {
	await open(page);
	const r = row(page, 'Mamma Mia');
	await swipe(r, 0.3, async () => expect(await shift(r)).toBeGreaterThan(50));
	await expect(r).toHaveAttribute('data-status', 'ready');
	await expect.poll(() => shift(r)).toBe(0);
	// The click a drag ends with is no tap.
	await r.locator('.g').dispatchEvent('click');
	await expect(page.locator('[data-state="rows"]')).not.toHaveAttribute('data-opened', /./);
	await r.locator('.g').click();
	await expect(page.locator('[data-state="rows"]')).toHaveAttribute('data-opened', 's4');
});

test('AT-F-10: a banned row, one in the line, and every row offline do not move', async ({ page }) => {
	await open(page);
	for (const r of [row(page, 'Gimme'), row(page, 'Dancing Queen'), row(page, 'Mamma Mia', 'rows-offline')]) {
		const before = await r.getAttribute('data-status');
		await swipe(r, 0.6, async () => expect(await shift(r)).toBe(0));
		await expect(r).toHaveAttribute('data-status', before!);
	}
	await expect(row(page, 'Gimme').getByText('Banned here')).toBeVisible();
	await expect(row(page, 'Mamma Mia', 'rows-offline').getByRole('button', { name: 'Add to the line' })).toHaveCount(0);
});

test('AT-F-11: the row’s Add to the line adds in place, and focused it shows the Add strip', async ({ page }) => {
	await open(page);
	const r = row(page, 'Mamma Mia');
	await r.getByRole('button', { name: 'More for Mamma Mia' }).focus();
	await page.keyboard.press('Tab');
	const add = r.getByRole('button', { name: 'Add to the line' });
	await expect(add).toBeFocused();
	await expect(r.locator('.reveal')).toHaveCSS('width', '96px');
	await page.keyboard.press('Enter');
	await expect(r).toHaveAttribute('data-status', 'added');
});

test.describe('rule 7: the peek', () => {
	test.use({ hasTouch: true, isMobile: true });

	test('the first row peeks once on a touch screen with motion on', async ({ page }) => {
		await open(page, false);
		const r = row(page, 'Waterloo');
		await expect.poll(() => shift(r), { timeout: 3000 }).toBe(56);
		await expect.poll(() => shift(r), { timeout: 3000 }).toBe(0);
		await expect.poll(() => shift(row(page, 'Mamma Mia'))).toBe(0);
	});

	test('under Reduce motion there is no peek', async ({ page }) => {
		await open(page, true);
		await page.waitForTimeout(1200);
		expect(await shift(row(page, 'Waterloo'))).toBe(0);
	});
});
