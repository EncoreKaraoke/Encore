// C1b on the gallery (02 C1b, C9 C-SHT-05; QA-08, QA-09): every drawer state at 390 and 1280, 100 % and 130 %, under
// quality(page) and axe; its snaps, drag, pull-up, keyboard path and the Everyone · Mine view.
import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { quality, watchQuality, formatFailures } from '../parity/quality';
import { PHASES, frameQuery, type FrameParams } from '$lib/gallery/enc/registry';
import { en } from '$lib/copy/en';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const STATES = ['at-song', 'at-line', 'at-mine', 'empty', 'at-line-locked', 'at-line-offline', 'at-line-tv'];
const SIZES = { phone: { width: 390, height: 844 }, wide: { width: 1280, height: 800 } } as const;

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?section=C1b', '[data-c1b]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());
test.afterEach(async ({ page }, info) => {
	if (info.status === info.expectedStatus) return;
	await info.attach('vite.log', { body: gallery?.log() ?? '' });
	await info.attach('page.txt', { body: page.url() });
});

async function openC1b(page: Page, p: Partial<FrameParams> & { state?: string } = {}): Promise<void> {
	const frame = p.frame ?? 'phone';
	await page.setViewportSize(SIZES[frame === 'wide' ? 'wide' : 'phone']);
	await page.emulateMedia({ reducedMotion: p.reduceMotion ? 'reduce' : 'no-preference' });
	await watchQuality(page);
	const q = frameQuery({
		frame,
		text: p.text ?? 100,
		phase: p.phase ?? 'peak',
		reduceMotion: !!p.reduceMotion,
		section: 'C1b'
	});
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}${p.state ? `&c1b=${p.state}` : ''}`, {
		waitUntil: 'networkidle'
	});
	await page.locator('[data-c1b]').waitFor();
}

// The side panel on wide (C-DRW-03), the drawer otherwise.
const drawer = (page: Page) => page.locator('[data-drawer], [data-region="side-panel"]');
const height = async (l: Locator) => (await l.boundingBox())!.height;

/** A slow touch (or mouse) drag on `el`: 30 steps 30 ms apart, `dy` px down (negative is up). */
const drag = (el: Locator, pointerType: string, dy: number) =>
	el.evaluate(
		async (node, [type, dist]) => {
			const r = node.getBoundingClientRect();
			const at = (name: string, y: number) =>
				node.dispatchEvent(
					new PointerEvent(name, { pointerId: 9, pointerType: type as string, clientY: y, bubbles: true })
				);
			const y0 = r.top + r.height / 2;
			at('pointerdown', y0);
			for (let i = 1; i <= 30; i++) {
				await new Promise((done) => setTimeout(done, 30));
				at('pointermove', y0 + ((dist as number) * i) / 30);
			}
			at('pointerup', y0 + (dist as number));
		},
		[pointerType, dy] as const
	);

/** `walk`: the focus walk reaches every stop (#2203), so it runs once per frame size, at text 100, peak, motion on. */
async function check(page: Page, frame: 'phone' | 'wide', walk = false): Promise<string[]> {
	const q = await quality(page, { surface: frame, ...(walk ? {} : { skip: ['focus'] as const }) });
	const axe = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
	return [
		...(q.length ? [formatFailures(q)] : []),
		...axe.violations.map((v) => `[axe ${v.id}] ${v.help}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
	];
}

for (const frame of ['phone', 'wide'] as const)
	for (const text of [100, 130] as const)
		test(`QA-08, QA-09: every drawer state passes quality and axe at ${frame}, text ${text}`, async ({ page }) => {
			test.setTimeout(180_000);
			const found: string[] = [];
			for (const state of STATES) {
				await openC1b(page, { frame, text, state });
				await expect(drawer(page), state).toBeVisible();
				for (const f of await check(page, frame, text === 100)) found.push(`${state}: ${f}`);
			}
			expect(found, found.join('\n')).toEqual([]);
		});

test('QA-08: the drawer at The line passes in every phase with reduced motion on and off', async ({ page }) => {
	const found: string[] = [];
	for (const phase of PHASES)
		for (const reduceMotion of [false, true]) {
			await openC1b(page, { phase, reduceMotion, state: 'at-line' });
			for (const f of await check(page, 'phone')) found.push(`${phase} ${reduceMotion}: ${f}`);
		}
	expect(found, found.join('\n')).toEqual([]);
});

test('C-DRW-01/02/04: the song card opens at 50 %, The line at 88 % with its heading in view and 3+ rows', async ({
	page
}) => {
	await openC1b(page, { state: 'at-song' });
	await page.waitForTimeout(500);
	expect(await height(drawer(page))).toBeCloseTo(844 * 0.5, -1);
	await expect(drawer(page)).toHaveAttribute('aria-label', en.drawer.label);

	await openC1b(page, { state: 'at-line' });
	await page.waitForTimeout(500);
	expect(await height(drawer(page))).toBeCloseTo(844 * 0.88, -1);
	await expect(drawer(page).getByRole('heading', { name: en.line.title })).toBeInViewport();
	const rows = drawer(page).locator('.row');
	let visible = 0;
	for (const r of await rows.all())
		if ((await r.isVisible()) && (await r.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight)))
			visible++;
	expect(visible).toBeGreaterThanOrEqual(3);
});

test('C-DRW-02: a touch drag snaps up and down and closes past half; a mouse and the line never drag it', async ({
	page
}) => {
	await openC1b(page, { state: 'at-song' });
	const d = drawer(page);
	const grab = d.getByRole('button', { name: en.drawer.closeHandle });
	await page.waitForTimeout(500);
	await drag(grab, 'mouse', -300);
	await page.waitForTimeout(500);
	expect(await height(d)).toBeCloseTo(422, -1);
	await drag(d.locator('.row').first(), 'touch', -300);
	await page.waitForTimeout(500);
	expect(await height(d)).toBeCloseTo(422, -1);
	await drag(grab, 'touch', -300);
	await page.waitForTimeout(500);
	expect(await height(d)).toBeCloseTo(743, -1);
	await drag(grab, 'touch', 250);
	await page.waitForTimeout(500);
	expect(await height(d)).toBeCloseTo(422, -1);
	await expect(d).toBeVisible(); // the drag's release is not a tap on the grab
	await drag(grab, 'touch', 260);
	await expect(d).toHaveCount(0);
});

test('C-SHT-05: a pull-up past 45 % opens the drawer; a short one slides back', async ({ page }) => {
	await openC1b(page);
	const pull = page.locator('[data-pull]');
	await drag(pull, 'touch', -60);
	await page.waitForTimeout(500);
	await expect(drawer(page)).toHaveCount(0);
	await drag(pull, 'touch', -260);
	await page.waitForTimeout(500);
	await expect(drawer(page)).toBeVisible();
	expect(await height(drawer(page))).toBeCloseTo(422, -1);
});

/** A touch gesture on `el` that moves `dy` px in 10 quick steps, holds still `holdMs`, then lifts (or not). */
const gesture = (el: Locator, dy: number, holdMs: number, lift: boolean) =>
	el.evaluate(
		async (node, [dist, hold, up]) => {
			const r = node.getBoundingClientRect();
			const at = (name: string, y: number) =>
				node.dispatchEvent(new PointerEvent(name, { pointerId: 11, pointerType: 'touch', clientY: y, bubbles: true }));
			const y0 = r.top + r.height / 2;
			at('pointerdown', y0);
			for (let i = 1; i <= 10; i++) {
				await new Promise((d) => setTimeout(d, 10));
				at('pointermove', y0 + ((dist as number) * i) / 10);
			}
			await new Promise((d) => setTimeout(d, hold as number));
			if (up) at('pointerup', y0 + (dist as number));
		},
		[dy, holdMs, lift] as const
	);

test('#2308 review: mid pull the drawer is an inert peek, and the dialog mounts only once the pull commits', async ({
	page
}) => {
	await openC1b(page);
	await gesture(page.locator('[data-pull]'), -260, 0, false);
	await expect(page.locator('[data-peek]')).toBeVisible();
	await expect(page.locator('[data-peek]')).toHaveAttribute('aria-hidden', 'true');
	await expect(page.locator('[role=dialog]')).toHaveCount(0);
	await page.locator('[data-pull]').dispatchEvent('pointerup', { pointerId: 11, pointerType: 'touch' });
	await expect(drawer(page)).toBeVisible();
	await expect(page.locator('[data-peek]')).toHaveCount(0);
	await expect(drawer(page)).toHaveAttribute('data-pulled', '');
});

test('#2308 review: a quick drag that pauses before lifting settles by distance, not as a fling', async ({ page }) => {
	await openC1b(page, { state: 'at-song' });
	const grab = drawer(page).getByRole('button', { name: en.drawer.closeHandle });
	await page.waitForTimeout(500);
	await gesture(grab, -60, 250, true); // fast enough to fling, but held 250 ms
	await page.waitForTimeout(500);
	expect(await height(drawer(page))).toBeCloseTo(422, -1);
	await gesture(grab, -60, 0, true); // the same drag lifted at once does fling up a snap
	await page.waitForTimeout(500);
	expect(await height(drawer(page))).toBeCloseTo(743, -1);
});

test('C-DRW-02, C-SHT-02: the grab closes it; Escape closes it and focus returns to the opener', async ({ page }) => {
	await openC1b(page);
	const opener = page.locator('[data-open="at-line"]');
	await opener.click();
	const d = drawer(page);
	// G-18 §6: opened at the line, focus lands on the line's own heading.
	await expect(d.locator('#ds-line')).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(d).toHaveCount(0);
	await expect(opener).toBeFocused();
	await opener.click();
	await d.getByRole('button', { name: en.drawer.closeHandle }).click();
	await expect(d).toHaveCount(0);
});

test('C-DRW-06: Everyone · Mine is a pressed toggle that filters the rows to your own', async ({ page }) => {
	await openC1b(page, { state: 'at-line' });
	const d = drawer(page);
	const everyone = d.getByRole('button', { name: en.line.everyone });
	const mine = d.getByRole('button', { name: en.line.mine(2) });
	await expect(everyone).toHaveAttribute('aria-pressed', 'true');
	await expect(d.locator('.row')).toHaveCount(8);
	await mine.click();
	await expect(mine).toHaveAttribute('aria-pressed', 'true');
	await expect(d.locator('.row')).toHaveCount(2);
	await openC1b(page, { state: 'empty' });
	await expect(drawer(page)).toContainText(en.line.empty);
});
