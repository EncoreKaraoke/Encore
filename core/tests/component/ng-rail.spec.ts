// ENC-NGF-006 on the gallery (next-gen shell.md §2, §4; NG-045, NG-046). AT-F-12: a rail shows 3.5 tiles, the half
// tile at the screen's right edge, at 390 and at 360; the corner ＋ is 28 px with a 44 px tap area. AT-F-13: a switch
// flips `aria-checked` on a tap or Space and the change applies at once. A screenshot per part and width fails on drift.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';

test.describe.configure({ mode: 'default' });

const PATH = '/components/enc/frame?frame=phone&section=NG-F-rail';
const READY = '[data-part="switch"] .row:last-child [role="switch"]';
const SIZES = [
	[390, 844],
	[360, 780]
] as const;

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), PATH, READY);
	await context.close();
});
test.afterAll(async () => gallery?.stop());

async function open(page: Page, width: number, height: number): Promise<void> {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width, height });
	await gallery.open(page, PATH, READY);
}

for (const [w, h] of SIZES) {
	test(`AT-F-12: at ${w} px the rail shows 3.5 tiles, the half tile at the right edge`, async ({ page }) => {
		await open(page, w, h);
		const part = page.locator('[data-part="rail"]');
		const { screen, tiles } = await part.evaluate((el) => ({
			screen: el.getBoundingClientRect().right,
			tiles: [...el.querySelectorAll('.rail > li')].map((li) => {
				const r = li.getBoundingClientRect();
				return { left: r.left, right: r.right, width: r.width };
			})
		}));
		expect(tiles.length).toBeGreaterThan(4);
		// Three whole tiles, then half of the fourth, cut by the screen's edge.
		for (const tile of tiles.slice(0, 3)) expect(tile.right).toBeLessThanOrEqual(screen);
		const half = tiles[3]!;
		expect((screen - half.left) / half.width).toBeCloseTo(0.5, 1);
		// The ratio, not a fixed width: three gaps and 3.5 tiles fill the screen from the page's left padding.
		const gap = tiles[1]!.left - tiles[0]!.right;
		expect(3 * gap + 3.5 * tiles[0]!.width).toBeCloseTo(screen - tiles[0]!.left, 0);
	});
}

test('NG-046: the corner ＋ is drawn 28 px and still takes a tap 7 px past its edge', async ({ page }) => {
	await open(page, 390, 844);
	const add = page.locator('[data-part="rail"] .tile .add').first();
	// The button is the 44 px tap area; its clear edge leaves a 28 px circle.
	const box = (await add.boundingBox())!;
	expect(box.width).toBeCloseTo(44, 0);
	expect(box.height).toBeCloseTo(44, 0);
	const edge = await add.evaluate((el) => parseFloat(getComputedStyle(el).borderTopWidth));
	expect(box.width - 2 * edge).toBeCloseTo(28, 0);
	expect(await add.evaluate((el) => getComputedStyle(el).backgroundClip)).toBe('padding-box');
	// The circle's corner sits inside the art's, a space.2xs in (wf.css `.tile .plus`).
	const art = (await page.locator('[data-part="rail"] .tile .art').first().boundingBox())!;
	expect(art.x + art.width - (box.x + box.width - edge)).toBeGreaterThan(0);
	// A whole tap 7 px left of the circle adds: the ＋ doesn't shrink under the finger and lose it between down and up.
	await page.mouse.click(box.x + edge - 7, box.y + box.height / 2);
	await expect(add).toHaveAttribute('data-kind', 'done');
});

test('AT-F-13: a tap or Space flips the switch, and the change applies at once', async ({ page }) => {
	await open(page, 390, 844);
	const part = page.locator('[data-part="switch"]');
	const buzz = part.getByRole('switch').nth(0);
	await expect(buzz).toHaveAttribute('aria-checked', 'true');
	await buzz.click();
	await expect(buzz).toHaveAttribute('aria-checked', 'false');
	await expect(part).toHaveAttribute('data-buzz', 'false');
	await buzz.focus();
	await page.keyboard.press('Space');
	await expect(buzz).toHaveAttribute('aria-checked', 'true');
	await expect(part).toHaveAttribute('data-buzz', 'true');
	// A switch that can't be used takes neither.
	const off = part.getByRole('switch').nth(2);
	await expect(off).toBeDisabled();
	await expect(off).toHaveAttribute('aria-checked', 'false');
});

for (const [w, h] of SIZES) {
	test(`every part matches its shot at ${w} px`, async ({ page }) => {
		await open(page, w, h);
		for (const id of ['hero', 'hero-tint', 'rail', 'switch']) {
			await expect(page.locator(`[data-part="${id}"]`)).toHaveScreenshot(`ng-rail-${id}-${w}.png`, {
				animations: 'disabled'
			});
		}
	});
}
