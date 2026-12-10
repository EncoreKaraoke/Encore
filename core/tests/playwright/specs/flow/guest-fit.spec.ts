// The guest phone fits its words (milestone 18) on an ENCORE_FIXTURES=1 build: a 63-character name never scrolls
// Discover (#3722) or S-07 (#3723) sideways, G-22's "rd" stays clear of the song line (#3731), and G-10's half sheet
// fits its content (DL-BLD-75, #3738). Each case runs at 390 and 320, and saves its frame.
import type { Page } from '@playwright/test';
import type { World } from '../../world/fixtures';
import { test, expect } from '../../world/flow-room';

const PHONES = [
	{ width: 390, height: 844 },
	{ width: 320, height: 640 }
];
const shot = (page: Page, name: string) =>
	page.screenshot({ path: test.info().outputPath(`${name}-${page.viewportSize()?.width}.png`) });
const sideways = (page: Page) =>
	page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
async function sam(world: World, vp: { width: number; height: number }, path: string) {
	const page = await world.openPhone('Sam');
	await page.setViewportSize(vp);
	await page.goto(path);
	return page;
}

for (const vp of PHONES) {
	test(`#3722: a 63-character curator wraps or caps in Discover at ${vp.width}`, async ({ world }) => {
		const page = await sam(world, vp, '/?at=theo&names=long63');
		await expect(page.locator('[data-shelf]').first()).toBeVisible({ timeout: 15_000 });
		expect(await sideways(page)).toBe(0);
		// "Picked by …" (shown from 390; 320 drops it) caps inside the column; "More crates from {name}" wraps.
		const lead = page.locator('.tag', { hasText: 'Picked by' }).first();
		if (vp.width >= 390) {
			const box = (await lead.boundingBox())!;
			expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
		}
		const more = page.locator('h3', { hasText: 'More crates from' });
		await expect(more).toHaveCount(1);
		expect((await more.boundingBox())!.width).toBeLessThan(vp.width);
		await shot(page, 'g05-long63');
	});

	for (const state of ['ended', 'ended-kept']) {
		test(`#3723: S-07 ${state} wraps a 63-character ender at ${vp.width}`, async ({ world }) => {
			const page = await sam(world, vp, `/ended?at=finale&state=${state}&names=long63`);
			const text = page.locator('[data-screen="S-07"] .text');
			await expect(text).toBeVisible({ timeout: 15_000 });
			expect(await sideways(page)).toBe(0);
			expect((await text.boundingBox())!.height).toBeGreaterThan(40);
			await shot(page, `s07-${state}-long63`);
		});
	}

	test(`#3731: G-22's "rd" sits beside the 3, under the song line, at ${vp.width}`, async ({ world }) => {
		const page = await sam(world, vp, '/turn?at=theo');
		const sup = page.locator('[data-screen="G-22"] .num sup');
		await expect(sup).toHaveText('rd', { timeout: 15_000 });
		const m = await sup.evaluate((el) => {
			const box = (n: Node) => {
				const r = document.createRange();
				r.selectNodeContents(n);
				return r.getBoundingClientRect();
			};
			const h1 = el.closest('h1')!;
			return {
				song: document.querySelector('[data-screen="G-22"] .song')!.getBoundingClientRect().bottom,
				sup: box(el).top,
				num: box(h1.firstChild!).top
			};
		});
		// The suffix's box starts under the song line and no higher than the numeral's.
		expect(m.sup, JSON.stringify(m)).toBeGreaterThanOrEqual(m.song);
		expect(m.sup, JSON.stringify(m)).toBeGreaterThanOrEqual(m.num);
		await shot(page, 'g22-ordinal');
	});

	test(`#3738: G-10's half sheet fits its content at ${vp.width}`, async ({ world }) => {
		const page = await sam(world, vp, '/song/valerie?at=arrive&state=joined');
		const sheet = page.locator('[data-region="song-sheet"]');
		await expect(sheet).toBeVisible({ timeout: 15_000 });
		await expect.poll(() => sheet.evaluate((el) => el.getAnimations().length)).toBe(0);
		const m = await sheet.evaluate((el) => {
			const body = el.querySelector<HTMLElement>('[data-region="sheet-body"]')!;
			const end = Math.max(...[...body.children].map((c) => c.getBoundingClientRect().bottom));
			const pad = parseFloat(getComputedStyle(body).paddingBottom);
			return { band: body.getBoundingClientRect().bottom - pad - end, h: el.getBoundingClientRect().height };
		});
		// No empty band under the chip, and no taller than the 94 % cap (the prototype's, #4841).
		expect(m.band).toBeLessThanOrEqual(1);
		expect(m.h).toBeLessThanOrEqual(vp.height * 0.94 + 1);
		await shot(page, 'g10-half');
	});
}
