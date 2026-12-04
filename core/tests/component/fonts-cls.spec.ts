// DS-19 on the gallery (02 §9 "0 CLS on the gallery", gate claim 11's pattern): with the phone faces held back past the
// first paint, /components/enc loads with no layout shift at all; once they are cached it loads with none either.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';

const HOLD_MS = 1500;
const CLS_ZERO = 0.001;
const PATH = '/components/enc/frame';
const READY = 'section#C1';

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery(PATH);
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), PATH, READY);
	await context.close();
});
test.afterAll(async () => gallery?.stop());

/** Every layout shift since navigation (buffered), read once the held fonts have long arrived. */
async function shiftsAfterLoad(page: Page, hold: number) {
	await page.goto(`${gallery.baseURL}${PATH}`, { waitUntil: 'load' });
	await page.locator(READY).waitFor();
	await page.waitForTimeout(hold + 1500);
	return page.evaluate(
		() =>
			new Promise<{
				cls: number;
				shifts: { value: number; sources: string[] }[];
				faces: string[];
				displays: string[];
			}>((resolve) => {
				const shifts: { value: number; sources: string[] }[] = [];
				new PerformanceObserver((list) => {
					for (const e of list.getEntries() as (PerformanceEntry & {
						value: number;
						hadRecentInput: boolean;
						sources?: { node?: Node }[];
					})[])
						if (!e.hadRecentInput)
							shifts.push({
								value: e.value,
								sources: (e.sources ?? []).map((s) => {
									const el = s.node as HTMLElement | undefined;
									return el
										? `${el.nodeName}${el.closest('section')?.id ? `@${el.closest('section')!.id}` : ''}:${(el.textContent ?? '').trim().slice(0, 20)}`
										: '?';
								})
							});
				}).observe({ type: 'layout-shift', buffered: true });
				requestAnimationFrame(() =>
					requestAnimationFrame(() => {
						const faces = [...document.fonts]
							.filter((f) => f.family.startsWith('Encore'))
							.map((f) => `${f.family} ${f.weight} ${f.status}`);
						// The web faces only: the `… Fallback` aliases are local() faces with nothing to wait for.
						const displays = [...document.fonts]
							.filter((f) => f.family.startsWith('Encore') && !f.family.endsWith('Fallback'))
							.map((f) => `${f.family} ${f.weight} ${f.display}`);
						resolve({ cls: shifts.reduce((sum, s) => sum + s.value, 0), shifts, faces, displays });
					})
				);
			})
	);
}

test('DS-19: the gallery loads with 0 CLS, with the phone faces held back and once they are cached', async ({
	browser
}) => {
	test.setTimeout(120_000);
	// The service worker precaches static/ and would answer the font requests before page.route sees them.
	const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
	const page = await ctx.newPage();
	const fonts: string[] = [];
	let hold = HOLD_MS;
	await page.route('**/*.woff2', async (route) => {
		fonts.push(new URL(route.request().url()).pathname);
		await new Promise((r) => setTimeout(r, hold));
		await route.continue();
	});

	const late = await shiftsAfterLoad(page, HOLD_MS);
	hold = 0;
	const cached = await shiftsAfterLoad(page, 0);
	await ctx.close();
	console.log(`DS-19 gallery CLS: held ${late.cls}, cached ${cached.cls}; fonts ${[...new Set(fonts)].join(', ')}`);

	// "0 CLS" to the 3 decimals CLS is reported in: a face swapping in shifts text by whole pixels (CLS ~0.01+), while
	// the live song clock's ticks can move a sub-pixel (measured up to 0.0004), which no one sees.
	expect(late.cls, `layout shifts with the fonts held back: ${JSON.stringify(late.shifts)}`).toBeLessThan(CLS_ZERO);
	expect(cached.cls, `layout shifts with the fonts cached: ${JSON.stringify(cached.shifts)}`).toBeLessThan(CLS_ZERO);
	// A face on `swap` would still pass the CLS bound while its fallback metrics hold, so DS-19's `optional` is asserted
	// directly, on every phone face the gallery loads.
	expect([...late.displays].sort()).toEqual([
		'Encore Body 400 optional',
		'Encore Body 600 optional',
		'Encore Sign 700 optional'
	]);
	// NON-VACUITY: the gallery really asked for the phone faces, and drew the held load in the metric-adjusted fallbacks.
	expect(fonts.length).toBeGreaterThan(0);
	expect(late.faces.some((f) => f.includes('Fallback') && f.endsWith('loaded'))).toBe(true);
});
