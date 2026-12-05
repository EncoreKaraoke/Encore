// C12 check rows and the alert plates in the gallery (ENC-DS-116; QA-08, QA-09, DS-25): every state at 390 and 1280,
// 100 % and 130 %, three phases, reduced motion on and off. No overflow, tap targets, contrast, keyboard path, motion.
// shortcut: axe-core is ENC-DS-010's harness (#1885); these checks are the QA-08 floor until it lands.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../../world/gallery';
import { FRAMES, PHASES, TEXT_SIZES, frameQuery, type FrameName } from '$lib/gallery/enc/registry';

const CASES = [
	'ready',
	'not-ready',
	'details',
	'needs-you',
	'checking',
	'box-guest',
	'box-host',
	'hard',
	'asked',
	'hidden-mine',
	'skipped',
	'offline',
	'tv-dropped',
	'needs-you-offline'
];
const SECTIONS = ['C12', 'AlertPlates'];

test.describe.configure({ mode: 'serial' });

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/enc');
});
test.afterAll(async () => gallery?.stop());

type Opts = { frame: FrameName; text: 100 | 130; phase: (typeof PHASES)[number]; reduceMotion: boolean };
async function open(page: Page, o: Opts, section: string) {
	await page.setViewportSize({ width: FRAMES[o.frame].width, height: FRAMES[o.frame].height });
	const q = frameQuery({ ...o, section });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.locator(`[data-section="${section}"] [data-case]`).first().waitFor();
}

/** Every QA-08 finding in the section, as strings: an empty list passes. */
function findings(page: Page, section: string) {
	return page.evaluate((id) => {
		const out: string[] = [];
		const root = document.querySelector<HTMLElement>(`[data-section="${id}"]`)!;
		const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
		const lum = ([r, g, b]: number[]) => {
			const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
			return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
		};
		const bgOf = (el: Element | null): number[] => {
			for (; el; el = el.parentElement) {
				const c = rgb(getComputedStyle(el).backgroundColor);
				if (c.length >= 3 && (c[3] ?? 1) === 1) return c;
			}
			return [0, 0, 0];
		};
		if (document.documentElement.scrollWidth > document.documentElement.clientWidth)
			out.push(`page scrolls sideways: ${document.documentElement.scrollWidth}`);
		const box = root.getBoundingClientRect();
		for (const el of root.querySelectorAll<HTMLElement>('[data-case] *')) {
			const where = el.closest<HTMLElement>('[data-case]')!.dataset.case;
			const s = getComputedStyle(el);
			if (s.display === 'none' || s.visibility === 'hidden') continue;
			const r = el.getBoundingClientRect();
			if (r.width && (r.left < box.left - 1 || r.right > box.right + 1)) out.push(`${where}: ${el.tagName} overflows`);
			if (el.matches('button, a[href], summary')) {
				if (r.height < 44 || r.width < 44)
					out.push(`${where}: ${el.tagName} "${el.textContent?.trim()}" ${r.width}x${r.height}`);
			}
			for (const n of el.childNodes) {
				if (n.nodeType !== 3 || !n.textContent?.trim() || el.closest('[aria-hidden="true"]')) continue;
				if (el.scrollWidth > el.clientWidth + 1 && s.overflow === 'hidden')
					out.push(`${where}: "${n.textContent.trim()}" clipped`);
				const fg = rgb(s.color);
				const [hi, lo] = [lum(fg), lum(bgOf(el))].sort((a, b) => b - a);
				const ratio = (hi + 0.05) / (lo + 0.05);
				const size = parseFloat(s.fontSize);
				const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
				const disabled = el.closest('[aria-disabled="true"], :disabled');
				if (!disabled && ratio < (large ? 3 : 4.5))
					out.push(`${where}: "${n.textContent.trim()}" contrast ${ratio.toFixed(2)}`);
			}
		}
		return out;
	}, section);
}

for (const frame of ['phone', 'wide'] as const)
	for (const text of TEXT_SIZES)
		for (const phase of PHASES)
			for (const reduceMotion of [false, true])
				test(`C12 at ${frame} ${text} %, ${phase}, motion ${reduceMotion ? 'reduced' : 'on'}: every state fits and reads`, async ({
					page
				}) => {
					for (const section of SECTIONS) {
						await open(page, { frame, text, phase, reduceMotion }, section);
						expect(await findings(page, section), section).toEqual([]);
					}
					await open(page, { frame, text, phase, reduceMotion }, 'C12');
					const shown = await page
						.locator('[data-section="C12"] [data-case]')
						.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.case));
					expect(shown).toEqual(CASES);
					if (reduceMotion) {
						const running = await page.evaluate(
							() =>
								document
									.getAnimations()
									.filter((a) => a.playState === 'running' && Number(a.effect?.getComputedTiming().duration) > 0).length
						);
						expect(running, 'reduced motion: the Checking spinner is a static ring').toBe(0);
					}
				});

// PR evidence, not a check: `C12_SHOTS=1` saves both sections at 390, 320 and 1280, 100 % and 130 %.
test('C12 frames for review', async ({ page }, info) => {
	test.skip(!process.env.C12_SHOTS, 'set C12_SHOTS=1 to save the frames');
	for (const [frame, width] of [
		['phone', 390],
		['phone', 320],
		['wide', 1280]
	] as const)
		for (const text of TEXT_SIZES)
			for (const section of SECTIONS) {
				await open(page, { frame, text, phase: 'peak', reduceMotion: true }, section);
				await page.setViewportSize({ width, height: FRAMES[frame].height });
				await page.locator(`[data-section="${section}"]`).screenshot({
					path: info.outputPath(`${section.toLowerCase()}-${width}-${text}.png`)
				});
			}
});

test('C12 states: tag word, buttons and lines per state (H-04 §5)', async ({ page }) => {
	await open(page, { frame: 'phone', text: 100, phase: 'peak', reduceMotion: false }, 'C12');
	const row = (name: string) => page.locator(`[data-case="${name}"] .chk`);
	const buttons = async (name: string) => (await row(name).locator('button').allTextContents()).map((s) => s.trim());
	await expect(row('ready')).toContainText('Ready');
	await expect(row('ready').locator('.line')).toHaveCount(0);
	expect(await buttons('ready')).toEqual([]);
	expect(await buttons('not-ready')).toEqual(['Play a test song', 'Skip for tonight']);
	await expect(row('not-ready')).toContainText('Not ready');
	expect(await buttons('needs-you')).toEqual(['Yes, I heard it', 'No, play it again']);
	await expect(row('needs-you')).toHaveCSS('border-top-style', 'dashed');
	await expect(row('checking')).toContainText('Checking…');
	expect(await buttons('checking')).toEqual([]);
	expect(await buttons('box-guest')).toEqual(['Ask Ruth', 'Hide on my phone']);
	expect(await buttons('box-host')).toEqual(['Ask Ruth', 'Skip for tonight']);
	expect(await buttons('hard')).toEqual(['Ask Ruth']);
	expect(await buttons('asked')).toEqual(['Hide on my phone']);
	await expect(row('asked')).toContainText('Not ready');
	await expect(row('asked')).toContainText('Asked Ruth at 21:40.');
	expect(await buttons('hidden-mine')).toEqual(['Show it again']);
	await expect(row('hidden-mine')).toHaveCSS('border-top-style', 'dashed');
	await expect(row('skipped')).toContainText('Skipped tonight');
	expect(await buttons('skipped')).toEqual([]);
	await expect(row('box-guest').locator('.why')).toContainText("This is the box's job");
	await expect(row('details').locator('details summary')).toHaveText('Details');
	// Offline: both server actions wait with their reason; Skip for tonight is the room's, a server write (#2684).
	const offline = row('offline');
	await expect(offline.getByRole('button', { name: 'Play a test song' })).toBeDisabled();
	await expect(offline).toContainText("Changes wait until you're back.");
	const skip = offline.getByRole('button', { name: 'Skip for tonight' });
	await expect(skip).toBeDisabled();
	await expect(skip).toHaveAccessibleDescription("Changes wait until you're back.");
	await expect(offline).toContainText('Last checked 21:40.');
	// Needs you offline: both answers wait, and each says why (H-04 §5, C-BTN-02).
	const heard = row('needs-you-offline');
	for (const name of ['Yes, I heard it', 'No, play it again']) {
		const b = heard.getByRole('button', { name });
		await expect(b).toBeDisabled();
		await expect(b).toHaveAccessibleDescription("Changes wait until you're back.");
	}
	// TV dropped: the fix is the Open Screens link, not a server action.
	await expect(row('tv-dropped').getByRole('link', { name: 'Open Screens' })).toHaveAttribute('href', '/room/screens');
	expect(await buttons('tv-dropped')).toEqual([]);
});

test('C12 keyboard path: each row top to bottom, its buttons left to right, then Details', async ({ page }) => {
	await open(page, { frame: 'phone', text: 100, phase: 'peak', reduceMotion: false }, 'C12');
	await page.locator('[data-case="ready"]').click({ position: { x: 1, y: 1 } });
	const order: string[] = [];
	for (let i = 0; i < 14; i++) {
		await page.keyboard.press('Tab');
		order.push(
			await page.evaluate(() => {
				const a = document.activeElement as HTMLElement;
				return `${a.closest<HTMLElement>('[data-case]')?.dataset.case}:${a.textContent?.trim()}`;
			})
		);
	}
	expect(order.slice(0, 6)).toEqual([
		'not-ready:Play a test song',
		'not-ready:Skip for tonight',
		'details:Pair the TV',
		'details:Details',
		'details:Open Screens',
		'needs-you:Yes, I heard it'
	]);
	await page.locator('[data-case="details"] summary').focus();
	await page.keyboard.press('Enter');
	await expect(page.locator('[data-case="details"] details')).toHaveAttribute('open', '');
});

test('Alert plates: the three Encore variants, icon and word, and the old alert unchanged', async ({ page }) => {
	await open(page, { frame: 'phone', text: 100, phase: 'peak', reduceMotion: false }, 'AlertPlates');
	const plate = (v: string) => page.locator(`[data-section="AlertPlates"] [data-case="${v}"]`);
	await expect(plate('error')).toHaveAttribute('role', 'alert');
	await expect(plate('warn')).toHaveCSS('border-top-style', 'dashed');
	await expect(plate('ok')).toHaveCSS('border-top-style', 'solid');
	for (const v of ['error', 'warn', 'ok']) {
		await expect(plate(v).locator('svg')).toHaveCount(1);
		await expect(plate(v).locator('[data-slot="alert-title"]')).not.toBeEmpty();
		await expect(plate(v)).toHaveCSS('border-top-left-radius', '14px');
	}
	// The old gallery's alerts still render from the old config (DL-BLD-03).
	await page.goto(`${gallery.baseURL}/components`, { waitUntil: 'networkidle' });
	await expect(page.locator('.enc-alert')).toHaveCount(0);
	// Byte-identical old markup: no scoped style reaches the old alert, so it carries no `svelte-` class.
	const old = await page.locator('[data-slot="alert"]').evaluateAll((els) => els.map((e) => e.className));
	expect(old.length, 'the old gallery renders alerts').toBeGreaterThan(0);
	for (const c of old) expect(c, 'old alert class').not.toMatch(/\bsvelte-/);
});
