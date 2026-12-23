// ENC-NGF-004 in the /components/enc gallery: a ⋯ just above the mini-player opens its menu above it, in full (AT-F-06);
// Escape or the scrim closes it and focus returns to the ⋯ (AT-F-07); the arrow keys move between its items; and a
// destructive confirm is a centred alert on phone. axe (QA-09) runs over the section in the `component` project.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../../world/gallery';
import { frameQuery } from '$lib/gallery/enc/registry';

test.describe.configure({ mode: 'serial' });

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/enc');
});
test.afterAll(async () => gallery?.stop());

async function open(page: Page) {
	await page.setViewportSize({ width: 390, height: 844 });
	const q = frameQuery({ frame: 'phone', phase: 'peak', reduceMotion: true, section: 'NGF-004' });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.locator('section#NGF-004').waitFor();
}

const more = (page: Page, title: string) => page.getByRole('button', { name: `More for ${title}` });
const menu = (page: Page) => page.getByRole('menu');

test('AT-F-06: a ⋯ just above the mini-player opens its menu above it, fully visible', async ({ page }) => {
	await open(page);
	const dots = more(page, 'Chiquitita');
	const b = (await dots.boundingBox())!;
	// The shell's dock, its top a little under the last row: no room for the menu below the ⋯.
	const dockTop = b.y + b.height + 16;
	await page.evaluate((top) => {
		const dock = Object.assign(document.createElement('div'), { id: 'fake-dock' });
		dock.dataset.region = 'nowbar';
		Object.assign(dock.style, { position: 'fixed', inset: `${top}px 0 0 0` });
		document.body.append(dock);
	}, dockTop);
	await dots.click();
	const m = (await menu(page).boundingBox())!;
	expect(m.y).toBeGreaterThanOrEqual(0);
	expect(m.y + m.height).toBeLessThanOrEqual(b.y + 1);
	expect(m.x + m.width).toBeLessThanOrEqual(390);
	await page.keyboard.press('Escape');
	// The first row's has room, so it opens below.
	await more(page, 'Waterloo').click();
	const w = (await more(page, 'Waterloo').boundingBox())!;
	expect((await menu(page).boundingBox())!.y).toBeGreaterThanOrEqual(w.y + w.height - 1);
});

test('AT-F-07: Escape or the scrim closes the menu, and focus returns to its ⋯', async ({ page }) => {
	await open(page);
	const dots = more(page, 'Mamma Mia');
	await dots.click();
	await expect(menu(page)).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(menu(page)).toHaveCount(0);
	await expect(dots).toBeFocused();
	await dots.click();
	await page.mouse.click(8, 8);
	await expect(menu(page)).toHaveCount(0);
	await expect(dots).toBeFocused();
});

test('NGF-004: the arrow keys move between the menu items, past a disabled one', async ({ page }) => {
	await open(page);
	await more(page, 'Fernando').click();
	const item = (name: string) => page.getByRole('menuitem', { name });
	await expect(item('Move up')).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(item('Move down')).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(item('Remove from the line')).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(item('Move up')).toBeFocused();
	await page.keyboard.press('ArrowUp');
	await expect(item('Remove from the line')).toBeFocused();
});

test('NGF-004: a destructive confirm is a centred alert on phone', async ({ page }) => {
	await open(page);
	await page.getByRole('button', { name: 'Leave the room' }).click();
	const alert = page.getByRole('alertdialog', { name: 'Leave the room?' });
	await expect(alert).toBeVisible();
	const a = (await alert.boundingBox())!;
	expect(a.x + a.width / 2).toBeCloseTo(195, 0);
	expect(Math.abs(a.y + a.height / 2 - 422)).toBeLessThan(2);
	// Its action is the solid red `.btn.d`.
	const [fill, red] = await alert.locator('[data-confirm]').evaluate((el) => {
		const probe = Object.assign(document.createElement('i'), { style: 'color: var(--enc-color-status-error-fg)' });
		document.body.append(probe);
		const want = getComputedStyle(probe).color;
		probe.remove();
		return [getComputedStyle(el).backgroundColor, want];
	});
	expect(fill).toBe(red);
});
