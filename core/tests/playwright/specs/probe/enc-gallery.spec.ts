// THE A-03 GALLERY at /components/enc (DS-25, DL-BLD-05/08/15): every toggle combination renders with no JS error,
// every part due at GATE-2 has its anchored section, frames have the spec's sizes, and the old /components stays.
import { test, expect, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../../world/core';
import { startGallery, type Gallery } from '../../world/gallery';
import { DUE, FRAMES, PHASES, TEXT_SIZES, frameQuery, type FrameName } from '$lib/gallery/enc/registry';

/** Each section file's declared surfaces, read off its `meta`; a DUE id with no file is pending and shows everywhere. */
function declaredSurfaces(): Map<string, string[]> {
	const out = new Map<string, string[]>();
	const files = readdirSync(join(repoRoot, 'src/lib'), { recursive: true, encoding: 'utf8' });
	for (const f of files.filter((p) => p.endsWith('.gallery.svelte'))) {
		const src = readFileSync(join(repoRoot, 'src/lib', f), 'utf8');
		const id = /\bid:\s*'([^']+)'/.exec(src)?.[1];
		const list = /\bsurfaces:\s*\[([^\]]*)\]/.exec(src)?.[1];
		const names = [...(list ?? '').matchAll(/'(\w+)'/g)].map((m) => m[1]!);
		if (id && list) out.set(id, names);
	}
	return out;
}
const SURFACES = declaredSurfaces();
// The gallery's own order (`buildSections`): DUE first, then every other section file by id, read off the files so a
// new section can't drift from this list (#2640: C-22, C-25 and ShamePopup were missing).
const dueIds = new Set(DUE.map((d) => d.id));
const extraIds = [...SURFACES.keys()].filter((id) => !dueIds.has(id)).sort((a, b) => a.localeCompare(b));
const shownIn = (frame: FrameName) =>
	[...DUE.map((d) => d.id), ...extraIds].filter((id) => SURFACES.get(id)?.includes(FRAMES[frame].surface) ?? true);

test.describe.configure({ mode: 'serial' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/enc');
	// Warmed apart, as the component specs do: the optimiser's first-visit reload is a 504 the error check would count.
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame', '[data-section="C1"]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());
test.afterEach(async ({ page }, info) => {
	if (info.status === info.expectedStatus) return;
	await info.attach('vite.log', { body: gallery?.log() ?? '' });
	await info.attach('page.txt', { body: `${page.url()}\n${await page.content().catch(() => '')}` });
});

/** Page errors and console errors, from this point on. */
function errors(page: Page): string[] {
	const seen: string[] = [];
	page.on('pageerror', (e) => seen.push(e.message));
	page.on('console', (m) => void (m.type() === 'error' && seen.push(m.text())));
	return seen;
}

test('DS-25: every frame × text × phase × motion combination renders every section with no JS error', async ({
	page
}) => {
	test.setTimeout(180_000);
	const seen = errors(page);
	await gallery.open(page, '/components/enc/frame', '[data-section="C1"]');
	for (const frame of Object.keys(FRAMES) as FrameName[]) {
		await page.setViewportSize({ width: FRAMES[frame].width, height: FRAMES[frame].height });
		// A section this frame shows: C1 is app-only, so waiting on it in the TV frame never resolved.
		const first = `[data-section="${shownIn(frame)[0]}"]`;
		for (const text of TEXT_SIZES)
			for (const phase of PHASES)
				for (const reduceMotion of [false, true]) {
					const q = frameQuery({ frame, text, phase, reduceMotion, section: null });
					await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
					await page.locator(first).waitFor({ timeout: 10_000 });
					const root = page.locator('html');
					await expect(root, q).toHaveAttribute('data-phase', phase);
					if (text === 130) await expect(root, q).toHaveAttribute('data-text', '130');
					else await expect(root, q).not.toHaveAttribute('data-text');
					if (reduceMotion) await expect(root, q).toHaveAttribute('data-motion', 'reduce');
					else await expect(root, q).not.toHaveAttribute('data-motion');
					const ids = await page.locator('[data-section]').evaluateAll((els) => els.map((e) => e.id));
					expect(ids, q).toEqual(shownIn(frame));
				}
	}
	expect(seen).toEqual([]);
});

test('DS-25: 130 % text grows the frame root font size; 100 % leaves it alone', async ({ page }) => {
	const size = async (text: 100 | 130) => {
		await page.goto(`${gallery.baseURL}/components/enc/frame?text=${text}`, { waitUntil: 'networkidle' });
		await page.locator('[data-section="C1"]').waitFor();
		return page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
	};
	expect((await size(130)) / (await size(100))).toBeCloseTo(1.3, 2);
});

test('DS-25: ?section= shows one anchored section', async ({ page }) => {
	await page.goto(`${gallery.baseURL}/components/enc/frame?section=C8`, { waitUntil: 'networkidle' });
	await expect(page.locator('[data-section]')).toHaveCount(1);
	await expect(page.locator('section#C8')).toBeVisible();
});

test.describe('a section that fails to load', () => {
	// The app's service worker would fetch the module past page.route.
	test.use({ serviceWorkers: 'block' });
	test('#2920: a section whose code fails to load says so, rather than an empty frame', async ({ page }) => {
		// The module request only: the `?raw` source read that finds the file still answers.
		await page.route(/Button\.gallery\.svelte(?!.*raw)/, (r) => r.abort());
		await page.goto(`${gallery.baseURL}/components/enc/frame?section=C8`, { waitUntil: 'networkidle' });
		await expect(page.locator('[data-load-error]')).toContainText('C8 failed to load');
		await expect(page.locator('[data-section]')).toHaveCount(0);
	});
});

test('DS-25, DL-BLD-08: the index frame is 390 / 1280 for app parts and 960 × 540 for TV, and toggles drive it', async ({
	page
}) => {
	const seen = errors(page);
	await gallery.open(page, '/components/enc', 'iframe[data-frame]');
	const frame = page.locator('iframe[data-frame]');
	const box = async () => frame.evaluate((el) => [el.clientWidth, el.clientHeight]);
	expect((await box())[0]).toBe(390);
	await page.getByRole('button', { name: /^wide/ }).click();
	expect((await box())[0]).toBe(1280);
	await page.getByRole('button', { name: /^TV/ }).click();
	expect(await box()).toEqual([960, 540]);
	await page.getByRole('button', { name: '1.3' }).click();
	await page.getByRole('button', { name: 'late' }).click();
	await page.getByRole('button', { name: 'Reduce motion' }).click();
	await expect(frame).toHaveAttribute('src', /frame=tv&text=130&phase=late&motion=reduce/);
	const inner = page.frameLocator('iframe[data-frame]');
	await expect(inner.locator('html')).toHaveAttribute('data-phase', 'late');
	await expect(inner.locator('[data-section="C11"]')).toBeAttached();
	expect(seen).toEqual([]);
});

test('DL-BLD-15: the old /components gallery still serves, in its own shell', async ({ page }) => {
	const res = await page.goto(`${gallery.baseURL}/components`, { waitUntil: 'networkidle' });
	expect(res?.ok()).toBe(true);
	await expect(page.locator('.app-shell')).toBeAttached();
	await expect(page.locator('[data-ui="enc"]')).toHaveCount(0);
});
