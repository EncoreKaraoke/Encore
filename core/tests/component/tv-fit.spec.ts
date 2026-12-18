// ENC-TVF-005 on the gallery (TV-10, TVS-14, TVS-15; 04 §3, DL-OWN-23): T-02's Who's here at 960 × 540. At every
// headcount the row is bubbles and "n here"; beside the host chip "n here" stays whole and nothing spills; the host
// chip stays beside the row, last; and with nothing changing, no fit pass runs (no mutation of the row for 2 s).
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

async function open(page: Page): Promise<void> {
	await page.setViewportSize({ width: 960, height: 540 });
	const q = frameQuery({ frame: 'tv', phase: 'peak', reduceMotion: true, section: 'TV-fit' });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.locator(`${FIT} [data-bubble]`).first().waitFor();
}

const shownCount = (page: Page) => page.locator(`${FIT} [data-bubble]:not([hidden])`).count();

test('TV-10: beside the host chip, "n here" stays whole, nothing spills, the host stays last', async ({
	page
}, testInfo) => {
	await open(page);
	expect(await shownCount(page)).toBeGreaterThanOrEqual(1);
	await expect(row(page).locator('.count')).toHaveText('8 here');
	// Nothing spills: the row's content fits its box, and the host chip shows beside it, last.
	expect(await row(page).evaluate((r) => r.scrollWidth <= r.clientWidth + 1)).toBe(true);
	const here = page.locator(`${FIT} [data-whos-here]`);
	await expect(here.locator('[data-host-slot]')).toBeVisible();
	expect(await here.evaluate((h) => h.lastElementChild?.hasAttribute('data-host-slot'))).toBe(true);
	expect(await paintGuards(page)).toEqual([]);
	expect(await tvBudget(page)).toEqual([]);
	await page.screenshot({ path: testInfo.outputPath('tvf005-fit.png') });
});

test('T-02: 20 people are eight bubbles with "20 here", in a row named Who\'s here (DL-OWN-28)', async ({ page }) => {
	await open(page);
	const here = page.locator(`${BUBBLES} [data-whos-here]`);
	await expect(here.getByRole('group', { name: "Who's here" })).toHaveCount(1);
	await expect(here.getByText("Who's here")).toHaveCount(0);
	await expect(here.locator('[data-bubble]')).toHaveCount(8);
	await expect(here.locator('.row .count')).toHaveText('20 here');
});

test('TVS-15: with nothing changing, no fit pass runs: the row is not touched for 2 s', async ({ page }) => {
	await open(page);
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
