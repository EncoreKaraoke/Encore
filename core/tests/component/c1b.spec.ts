// C1b on the gallery (02 C1b; QA-08, QA-09): every side panel state at 1280, under quality(page) and axe, and its
// Everyone · Mine view. The phone's drawer, with its snaps, drag and pull-up, is gone (ENC-NGBE-090): a phone has Now.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { quality, watchQuality, formatFailures } from '../parity/quality';
import { PHASES, frameQuery, type FrameParams } from '$lib/gallery/enc/registry';
import { en } from '$lib/copy/en';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const STATES = ['at-song', 'at-line', 'at-mine', 'empty', 'at-line-locked', 'at-line-tv'];
const WIDE = { width: 1280, height: 800 };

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
	await page.setViewportSize(WIDE);
	await page.emulateMedia({ reducedMotion: p.reduceMotion ? 'reduce' : 'no-preference' });
	await watchQuality(page);
	const q = frameQuery({ frame: 'wide', phase: p.phase ?? 'peak', reduceMotion: !!p.reduceMotion, section: 'C1b' });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}${p.state ? `&c1b=${p.state}` : ''}`, {
		waitUntil: 'networkidle'
	});
	await page.locator('[data-c1b]').waitFor();
}

const panel = (page: Page) => page.locator('[data-drawer], [data-region="side-panel"]');

/** `walk`: the focus walk reaches every stop (#2203), so it runs once, at peak, motion on. */
async function check(page: Page, walk = false): Promise<string[]> {
	const q = await quality(page, { surface: 'wide', ...(walk ? {} : { skip: ['focus'] as const }) });
	const axe = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
	return [
		...(q.length ? [formatFailures(q)] : []),
		...axe.violations.map((v) => `[axe ${v.id}] ${v.help}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
	];
}

test('QA-08, QA-09: every side panel state passes quality and axe at wide', async ({ page }) => {
	test.setTimeout(180_000);
	const found: string[] = [];
	for (const state of STATES) {
		await openC1b(page, { state });
		await expect(panel(page), state).toBeVisible();
		for (const f of await check(page, true)) found.push(`${state}: ${f}`);
	}
	expect(found, found.join('\n')).toEqual([]);
});

test('QA-08: the side panel at The line passes in every phase with reduced motion on and off', async ({ page }) => {
	const found: string[] = [];
	for (const phase of PHASES)
		for (const reduceMotion of [false, true]) {
			await openC1b(page, { phase, reduceMotion, state: 'at-line' });
			for (const f of await check(page)) found.push(`${phase} ${reduceMotion}: ${f}`);
		}
	expect(found, found.join('\n')).toEqual([]);
});

test('C-DRW-06: Everyone · Mine is a pressed toggle that filters the rows to your own', async ({ page }) => {
	await openC1b(page, { state: 'at-line' });
	const d = panel(page);
	const everyone = d.getByRole('button', { name: en.line.everyone });
	const mine = d.getByRole('button', { name: en.line.mine(2) });
	await expect(everyone).toHaveAttribute('aria-pressed', 'true');
	await expect(d.locator('.row')).toHaveCount(8);
	await mine.click();
	await expect(mine).toHaveAttribute('aria-pressed', 'true');
	await expect(d.locator('.row')).toHaveCount(2);
	await openC1b(page, { state: 'empty' });
	await expect(panel(page)).toContainText(en.line.empty);
});
