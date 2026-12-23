// ENC-NGF-006 in the /components/enc gallery: the rail shows 3.5 tiles with the half tile at the right edge at 390
// and 360 (AT-F-12), the corner ＋ is 28px with a 44px hit area (NG-046), and the switch flips by tap or Space, in
// place (AT-F-13). axe (QA-09) runs over the section in the `component` project.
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

async function open(page: Page, width: number) {
	await page.setViewportSize({ width, height: 844 });
	const q = frameQuery({ frame: 'phone', phase: 'peak', reduceMotion: true, section: 'NGF-006' });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.locator('section#NGF-006').waitFor();
}

for (const width of [390, 360])
	test(`AT-F-12: at ${width}px a rail shows 3.5 tiles, the half tile at the right edge`, async ({ page }) => {
		await open(page, width);
		const m = await page.locator('[data-state="rail"] .rail').evaluate((rail) => {
			const lis = [...rail.querySelectorAll(':scope > li')].map((li) => li.getBoundingClientRect());
			return { right: rail.getBoundingClientRect().right, view: innerWidth, lis: lis.map((r) => [r.left, r.width]) };
		});
		const [first, , , fourth] = m.lis as [number, number][];
		// The rail bleeds to the screen's edge, and that edge cuts the fourth tile in half.
		expect(Math.abs(m.right - m.view)).toBeLessThanOrEqual(1);
		expect(Math.abs(fourth![0] + fourth![1] / 2 - m.right)).toBeLessThanOrEqual(1);
		// Every tile is the same width.
		for (const [, w] of m.lis) expect(Math.abs(w - first![1])).toBeLessThanOrEqual(0.5);
	});

test('NG-046: the corner ＋ is 28px in the art, and its hit area is 44px', async ({ page }) => {
	await open(page, 390);
	const add = page.locator('[data-state="rail"] .add[data-corner]').first();
	// The button is the 44px hit area; its circle, drawn inside it, is 28px.
	const box = await add.boundingBox();
	expect([Math.round(box!.width), Math.round(box!.height)]).toEqual([44, 44]);
	const circle = await add.evaluate((el) => {
		const s = getComputedStyle(el, '::before');
		return [parseFloat(s.width), parseFloat(s.height), parseFloat(s.left)];
	});
	expect(circle.map(Math.round)).toEqual([28, 28, 8]);
	// A tap just outside the circle, inside the 44px area, still adds.
	const before = await add.getAttribute('data-kind');
	await page.mouse.click(box!.x + 2, box!.y + box!.height / 2);
	expect(before).toBe('add');
	await expect(add).toHaveAttribute('data-kind', 'done');
});

test('AT-F-13: a switch flips by tap and by Space, in place; a disabled one does not', async ({ page }) => {
	await open(page, 390);
	const url = page.url();
	const sw = page.locator('[data-state="switch"] [role="switch"]');
	await expect(sw).toHaveAttribute('aria-checked', 'false');
	await expect(sw).toHaveAccessibleName(/Buzz/);
	await sw.click();
	await expect(sw).toHaveAttribute('aria-checked', 'true');
	await sw.focus();
	await page.keyboard.press('Space');
	await expect(sw).toHaveAttribute('aria-checked', 'false');
	expect(page.url()).toBe(url);
	const off = page.locator('[data-state="switch-disabled"] [role="switch"]');
	await off.click({ force: true });
	await expect(off).toHaveAttribute('aria-checked', 'false');
	// The button, the hit area, is a tap tall; the track it draws is not.
	const hit = await sw.evaluate((el) => el.getBoundingClientRect().height);
	const track = await sw.evaluate((el) => parseFloat(getComputedStyle(el, '::before').height));
	expect(hit).toBeCloseTo(44, 0);
	expect(track).toBeLessThan(hit);
});
