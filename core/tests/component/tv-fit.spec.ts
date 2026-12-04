// ENC-TVF-005 on the gallery (TV-10, TVS-14, TVS-15; 04 §3): a Who's here row of 20 at 960 × 540. At font scale 1.3
// the row hides whole chips and says "+ n more" while every name keeps its size; the host chip stays last; and with
// nothing changing, no fit pass runs (no mutation of the row for 2 s).
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { frameQuery } from '$lib/gallery/enc/registry';
import { paintGuards, tvBudget } from '../playwright/world/tv';

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?frame=tv&section=TV-fit', '[data-fit-row]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());

async function open(page: Page, text: 100 | 130): Promise<void> {
	await page.setViewportSize({ width: 960, height: 540 });
	const q = frameQuery({ frame: 'tv', text, phase: 'peak', reduceMotion: true, section: 'TV-fit' });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.locator('[data-fit-more]').waitFor({ state: 'attached' });
	// The first pass runs on the frame after mount.
	await expect.poll(() => page.locator('[data-fit-item][hidden]').count()).toBeGreaterThan(0);
}

const shownCount = (page: Page) => page.locator('[data-fit-item]:not([hidden])').count();
const nameSize = (page: Page) =>
	page
		.locator('[data-fit-item]')
		.first()
		.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));

test('TV-10 at font scale 1.3: whole chips hide, "+ n more" counts them, text keeps its size, the host stays last', async ({
	page
}, testInfo) => {
	await open(page, 100);
	const at100 = { shown: await shownCount(page), px: await nameSize(page) };
	await open(page, 130);
	const shown = await shownCount(page);
	expect(shown).toBeGreaterThanOrEqual(1);
	expect(shown).toBeLessThan(at100.shown);
	await expect(page.locator('[data-fit-more]')).toHaveText(`+ ${20 - shown} more`);
	// Never shrunk: the name is the 1.3 scale of its 100 % size.
	expect(await nameSize(page)).toBeCloseTo(at100.px * 1.3, 1);
	// Nothing spills: the row's content fits its box, and the host chip shows, last.
	const row = page.locator('[data-fit-row]');
	expect(await row.evaluate((r) => r.scrollWidth <= r.clientWidth + 1)).toBe(true);
	await expect(page.locator('[data-fit-keep]')).toBeVisible();
	expect(await row.evaluate((r) => r.lastElementChild?.hasAttribute('data-fit-keep'))).toBe(true);
	expect(await paintGuards(page)).toEqual([]);
	expect(await tvBudget(page)).toEqual([]);
	await page.screenshot({ path: testInfo.outputPath('tvf005-fit-130.png') });
});

test('TVS-15: with nothing changing, no fit pass runs: the row is not touched for 2 s', async ({ page }) => {
	await open(page, 130);
	const writes = await page.locator('[data-fit-row]').evaluate(
		(row) =>
			new Promise<number>((done) => {
				let n = 0;
				const mo = new MutationObserver((rs) => (n += rs.length));
				mo.observe(row, { attributes: true, childList: true, characterData: true, subtree: true });
				setTimeout(() => (mo.disconnect(), done(n)), 2000);
			})
	);
	expect(writes).toBe(0);
});

test('TVS-15: a resize refits once: the row grows back to the 100 % fit', async ({ page }) => {
	await open(page, 130);
	const at130 = await shownCount(page);
	await page.evaluate(() => {
		document.documentElement.dataset.text = '100';
		document.documentElement.style.fontSize = '';
	});
	await page.setViewportSize({ width: 961, height: 540 });
	await expect.poll(() => shownCount(page)).toBeGreaterThan(at130);
});
