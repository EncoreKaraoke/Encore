// ENC-TVF-008 on the gallery (SHARED §3, §7; TV-09, TV-18, TV-19, TV-70): the TV component variants at 960 × 540 in
// every phase, at font scale 1 and 1.3: a 63-character name caps at 7.5 em with "…", the QR's squares carry no glow,
// the neon glow is only off the stage and off lyric size, the host chip's three forms, the paint guards and budget.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { PHASES, frameQuery, type FrameParams } from '$lib/gallery/enc/registry';
import { paintGuards, tvBudget } from '../playwright/world/tv';

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?frame=tv&section=TV-parts', '[data-part="chips"]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());

async function open(page: Page, p: Partial<FrameParams> = {}): Promise<void> {
	await page.setViewportSize({ width: 960, height: 540 });
	const q = frameQuery({
		frame: 'tv',
		text: p.text ?? 100,
		phase: p.phase ?? 'peak',
		reduceMotion: true,
		section: 'TV-parts'
	});
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.locator('[data-part="chips"]').waitFor();
}

test('TV-09: a 63-character name caps at 180 px with "…" and is never clipped mid-glyph', async ({ page }) => {
	await open(page);
	const name = page.locator('[data-part="long"] .name');
	const m = await name.evaluate((el) => ({
		w: el.getBoundingClientRect().width,
		cut: el.scrollWidth > el.clientWidth,
		overflow: getComputedStyle(el).textOverflow,
		px: parseFloat(getComputedStyle(el).fontSize)
	}));
	expect(m.px).toBe(24);
	expect(m.w).toBeLessThanOrEqual(180.5);
	expect(m.w).toBeGreaterThan(170);
	expect(m.cut).toBe(true);
	expect(m.overflow).toBe('ellipsis');
});

test('TV-18, TV-70: no glow on the QR squares; neon text only off the stage and off lyric size', async ({ page }) => {
	await open(page);
	for (const sel of ['[data-part="qr"] svg', '[data-part="qr"] path'])
		for (const el of await page.locator(sel).all()) {
			const s = await el.evaluate((e) => ({
				shadow: getComputedStyle(e).textShadow,
				filter: getComputedStyle(e).filter
			}));
			expect(s).toEqual({ shadow: 'none', filter: 'none' });
		}
	const shadow = (k: string) =>
		page
			.locator(`[data-neon="${k}"] .word`)
			.evaluate((e) => [getComputedStyle(e).textShadow, getComputedStyle(e).filter]);
	expect((await shadow('heading'))[0]).not.toBe('none');
	expect(await shadow('lyric')).toEqual(['none', 'none']);
	expect(await shadow('stage')).toEqual(['none', 'none']);
});

test('TVS-19: no host is nothing; a host with locks says them in words when asked, else only the padlock', async ({
	page
}) => {
	await open(page);
	await expect(page.locator('[data-host-case="none"] [data-host]')).toHaveCount(0);
	await expect(page.locator('[data-host-case="open"]')).toHaveText(/Alex is host/);
	await expect(page.locator('[data-host-case="locks"]')).toContainText('Skip, Line locked');
	await expect(page.locator('[data-host-case="quiet"]')).not.toContainText('locked');
	await expect(page.locator('[data-host-case="quiet"] svg')).toHaveCount(2);
});

for (const phase of PHASES)
	for (const text of [100, 130] as const)
		test(`TV-19 at ${phase}, ${text} %: paint guards and the base budget hold`, async ({ page }, testInfo) => {
			await open(page, { phase, text });
			expect(await paintGuards(page)).toEqual([]);
			expect(await tvBudget(page)).toEqual([]);
			// The QR overlay's words stay inside their frame-sized plate at both font scales.
			const fits = await page
				.locator('[data-part="qr"] .ovl')
				.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1);
			expect(fits).toBe(true);
			await page.screenshot({ path: testInfo.outputPath(`tvf008-${phase}-${text}.png`) });
		});
