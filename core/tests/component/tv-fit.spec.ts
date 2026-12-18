// ENC-TVF-005 on the gallery (TV-10, TVS-14, TVS-15; 04 §3, DL-OWN-23): T-02's Who's here at 960 × 540. At every
// headcount the row is bubbles and "n here"; at font scale 1.3 beside the host chip the last bubbles give way while
// "n here" stays whole at its size; the host chip stays beside the row, last; and with nothing changing, no fit pass
// runs (no mutation of the row for 2 s).
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { frameQuery } from '$lib/gallery/enc/registry';
import { paintGuards, tvBudget } from '../playwright/world/tv';

test.describe.configure({ mode: 'default' });

const FIT = '[data-state="fit"]';
const BUBBLES = '[data-state="bubbles"]';
const row = (page: Page) => page.locator(`${FIT} .row`);

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(
		await context.newPage(),
		'/components/enc/frame?frame=tv&section=TV-fit',
		`${FIT} [data-whos-here]`
	);
	await context.close();
});
test.afterAll(async () => gallery?.stop());

async function open(page: Page, text: 100 | 130): Promise<void> {
	await page.setViewportSize({ width: 960, height: 540 });
	const q = frameQuery({ frame: 'tv', text, phase: 'peak', reduceMotion: true, section: 'TV-fit' });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.locator(`${FIT} [data-bubble]`).first().waitFor();
}

const shownCount = (page: Page) => page.locator(`${FIT} [data-bubble]:not([hidden])`).count();
const countSize = (page: Page) =>
	row(page)
		.locator('.count')
		.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));

test('TV-10 at font scale 1.3: bubbles give way, "n here" stays whole at its size, the host stays last', async ({
	page
}, testInfo) => {
	await open(page, 100);
	const at100 = { shown: await shownCount(page), px: await countSize(page) };
	await open(page, 130);
	const shown = await shownCount(page);
	expect(shown).toBeGreaterThanOrEqual(1);
	expect(shown).toBeLessThanOrEqual(at100.shown);
	await expect(row(page).locator('.count')).toHaveText('8 here');
	// Never shrunk: the count is the 1.3 scale of its 100 % size.
	expect(await countSize(page)).toBeCloseTo(at100.px * 1.3, 1);
	// Nothing spills: the row's content fits its box, and the host chip shows beside it, last.
	expect(await row(page).evaluate((r) => r.scrollWidth <= r.clientWidth + 1)).toBe(true);
	const here = page.locator(`${FIT} [data-whos-here]`);
	await expect(here.locator('[data-host-slot]')).toBeVisible();
	expect(await here.evaluate((h) => h.lastElementChild?.hasAttribute('data-host-slot'))).toBe(true);
	expect(await paintGuards(page)).toEqual([]);
	expect(await tvBudget(page)).toEqual([]);
	await page.screenshot({ path: testInfo.outputPath('tvf005-fit-130.png') });
});

test('T-02: 20 people are eight bubbles with "20 here", in a row named Who\'s here (DL-OWN-28)', async ({ page }) => {
	await open(page, 100);
	const here = page.locator(`${BUBBLES} [data-whos-here]`);
	await expect(here.getByRole('group', { name: "Who's here" })).toHaveCount(1);
	await expect(here.getByText("Who's here")).toHaveCount(0);
	await expect(here.locator('[data-bubble]')).toHaveCount(8);
	await expect(here.locator('.row .count')).toHaveText('20 here');
});

test('TVS-15: with nothing changing, no fit pass runs: the row is not touched for 2 s', async ({ page }) => {
	await open(page, 130);
	const writes = await row(page).evaluate(
		(r) =>
			new Promise<number>((done) => {
				let n = 0;
				const mo = new MutationObserver((rs) => (n += rs.length));
				mo.observe(r, { attributes: true, childList: true, characterData: true, subtree: true });
				setTimeout(() => (mo.disconnect(), done(n)), 2000);
			})
	);
	expect(writes).toBe(0);
});

test('TVS-15: a resize refits once: the row comes back to the 100 % fit', async ({ page }) => {
	await open(page, 100);
	const at100 = await shownCount(page);
	await open(page, 130);
	await page.evaluate(() => {
		document.documentElement.dataset.text = '100';
		document.documentElement.style.fontSize = '';
	});
	await page.setViewportSize({ width: 961, height: 540 });
	await expect.poll(() => shownCount(page)).toBe(at100);
});
