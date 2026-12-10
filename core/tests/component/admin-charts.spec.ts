// ENC-ADMA-004 slice 2 (00-shell §6, A-23 §4) on the gallery (section AdminCharts): StackBar, SparkRow, TrendColumns
// and MetricsTable say their numbers in words, stack at 44em and 30em, and pass quality(page) and axe at 320 and 390,
// 100 and 130 %, and at 1280.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { quality, watchQuality, formatFailures } from '../parity/quality';
import { frameQuery } from '$lib/gallery/enc/registry';

/** `ADMIN_SHOTS=<dir>` writes each frame there, for the PR. */
const SHOTS = process.env.ADMIN_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SIZES = {
	p320: { width: 320, height: 640, frame: 'phone' },
	p390: { width: 390, height: 844, frame: 'phone' },
	w1280: { width: 1280, height: 800, frame: 'wide' }
} as const;

test.describe.configure({ mode: 'default' });
test.use({ serviceWorkers: 'block' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?section=AdminCharts', '[data-part=trend-columns]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());

async function open(page: Page, size: keyof typeof SIZES = 'p390', text: 100 | 130 = 100) {
	const s = SIZES[size];
	await page.setViewportSize({ width: s.width, height: s.height });
	const q = frameQuery({ frame: s.frame, text, phase: 'peak', reduceMotion: false, section: 'AdminCharts' });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.locator('[data-part=trend-columns]').waitFor();
}

test('StackBar: one img named with every part; the total at the end; the shared scale makes the longest full', async ({
	page
}) => {
	await open(page, 'w1280');
	const bars = page.locator('[data-part=stack-bar]');
	await expect(bars).toHaveCount(3);
	await expect(bars.first().getByRole('img')).toHaveAccessibleName(
		'Typical song: Waiting 40 s, Download 25 s, Stems 2 min 20 s, Lyrics 55 s'
	);
	await expect(bars.first()).toContainText('4 min 20 s');
	// Valerie is the longest (7 min 45 s), so its parts fill the bar.
	const widths = await bars
		.nth(1)
		.locator('[data-k]')
		.evaluateAll((els) => els.reduce((n, el) => n + parseFloat((el as HTMLElement).style.width), 0));
	expect(widths).toBeCloseTo(100, 1);
	// A part's words show inside only when they fit: Stems does on the laptop; a 5 s wait doesn't.
	await expect(bars.nth(1).locator('[data-k=stems] .in')).toBeVisible();
	await expect(bars.nth(1).locator('[data-k=stems] .in')).toHaveText('Stems 2 min 45 s');
	await expect(bars.nth(2).locator('[data-k=wait] .in')).toBeHidden();
	// On a phone the same parts are narrower, and their words step aside rather than clip.
	await open(page, 'p320');
	for (const seg of await page.locator('[data-part=stack-bar] .in:visible').all()) {
		const [inner, outer] = await seg.evaluate((el) => [el.scrollWidth, el.parentElement!.clientWidth]);
		expect(inner).toBeLessThanOrEqual(outer);
	}
});

test('StackBar at 130 %: only the total shows, the img still names every part', async ({ page }) => {
	await open(page, 'w1280', 130);
	await expect(page.locator('[data-part=stack-bar] .in').first()).toBeHidden();
	await expect(page.locator('[data-part=stack-bar]').first().getByRole('img')).toHaveAccessibleName(/Stems 2 min 20 s/);
});

test('SparkRow: one button named title, now line, the series in words, then "Open the chart"; the line is decorative', async ({
	page
}) => {
	await open(page);
	const row = page.locator('button[data-chart=trend]');
	// The hidden parts are their own boxes, so the computed name has a space before ":" and "."; screen readers
	// read past it, and the name still starts with the visible title (WCAG 2.5.3, axe below). The "·" keeps to the
	// item before it with a no-break space (`keepDots`, #3732), hence `\s`.
	await expect(row).toHaveAccessibleName(
		/^Songs made per day ?: 7 today\s· 39 in this filter ?\. Per day: 4, 9, 2, 0, 6, 11, 7\. Open the chart$/
	);
	await expect(row.locator('svg.spark')).toHaveAttribute('aria-hidden', 'true');
	expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test('TrendColumns: one img naming every day; a legend word for each colour; the tallest day fills the height', async ({
	page
}) => {
	await open(page);
	const trend = page.locator('[data-part=trend-columns]');
	const img = trend.getByRole('img');
	const name = await img.getAttribute('aria-label');
	expect(name).toMatch(/^Songs made per day\. /);
	expect(name!.split('; ')).toHaveLength(7);
	expect(name).toContain(': 11 made, 1 not');
	await expect(trend.getByRole('listitem')).toHaveText(['Made', 'Not made (striped)']);
	const fill = (col: Element) => {
		const parts = [...col.querySelectorAll('span')].map((s) => s.getBoundingClientRect().height);
		return parts.reduce((a, b) => a + b, 0) / col.getBoundingClientRect().height;
	};
	const tallest = await trend.locator('.col').nth(5).evaluate(fill);
	expect(tallest).toBeCloseTo(1, 1);
});

test('MetricsTable: a table on the laptop; at 44em and under label and value pairs; at 30em and under two to a row', async ({
	page
}) => {
	await open(page, 'w1280');
	const table = page.getByRole('table', { name: 'Stem models' });
	await expect(table.getByRole('columnheader')).toHaveText(['Model', 'Runs', 'Average', 'Speed', 'On']);
	const firstRow = table.locator('tbody tr').first();
	const display = () => firstRow.evaluate((tr) => getComputedStyle(tr).display);
	expect(await display()).toBe('table-row');
	// 600 px is under 44em and over 30em.
	await page.setViewportSize({ width: 600, height: 844 });
	expect(await display()).toBe('block');
	const label = await table
		.locator('td')
		.nth(2)
		.evaluate((td) => getComputedStyle(td, '::before').content);
	expect(label).toBe('"Average"');
	await open(page, 'p390');
	expect(await display()).toBe('grid');
	// The header stays for screen readers.
	await expect(table.getByRole('columnheader')).toHaveCount(5);
});

for (const size of Object.keys(SIZES) as (keyof typeof SIZES)[])
	for (const text of size === 'w1280' ? ([100] as const) : ([100, 130] as const))
		test(`quality(page) and axe at ${size}, text ${text} %`, async ({ page }) => {
			await watchQuality(page);
			await open(page, size, text);
			const failures = await quality(page, { surface: 'admin' });
			expect(failures, formatFailures(failures)).toEqual([]);
			const axe = await new AxeBuilder({ page }).include('.charts').withTags(WCAG_22_AA).analyze();
			expect(axe.violations.map((v) => v.id)).toEqual([]);
			if (SHOTS) await page.screenshot({ path: join(SHOTS, `charts-${size}-t${text}.png`), fullPage: true });
		});
