// C6 rows' singer bubbles on the gallery (02 C6, C7; #4752): at 360 and 390, 100 % and 130 % text, every initial's
// line box sits inside its circle. At 130 % the initial kept the body's line height in the 20 px `sm` circle, and its
// foot ran out of the bottom.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { frameQuery } from '$lib/gallery/enc/registry';

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?section=C6', '[data-state-name="everyone"]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());

/** Each bubble's circle and its initial's box, in CSS px. */
async function bubbles(page: Page): Promise<{ circle: DOMRect; initial: DOMRect }[]> {
	return page.locator('span.bubble[data-slot]').evaluateAll((els) =>
		els.map((el) => ({
			circle: el.getBoundingClientRect().toJSON() as DOMRect,
			initial: el.querySelector('[aria-hidden="true"]')!.getBoundingClientRect().toJSON() as DOMRect
		}))
	);
}

for (const width of [360, 390] as const)
	for (const text of [100, 130] as const)
		test(`C6 at ${width}, text ${text}: every singer initial sits inside its bubble`, async ({ page }) => {
			await page.setViewportSize({ width, height: 844 });
			const q = frameQuery({ frame: 'phone', text, phase: 'peak', reduceMotion: true, section: 'C6' });
			await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
			await page.locator('[data-state-name="everyone"]').waitFor();
			const found = await bubbles(page);
			expect(found.length).toBeGreaterThan(0);
			for (const { circle, initial } of found) {
				expect(initial.top, 'the initial starts inside its circle').toBeGreaterThanOrEqual(circle.top - 0.5);
				expect(initial.bottom, 'the initial ends inside its circle').toBeLessThanOrEqual(circle.bottom + 0.5);
			}
		});
