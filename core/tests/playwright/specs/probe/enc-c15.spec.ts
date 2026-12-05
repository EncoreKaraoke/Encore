// ENC-DS-119 C15 (02 C15; QA-08): Tag and FilterChips in the /components/enc gallery, every state, at 390 / 320 /
// 1280, 100 % and 130 % text, all three phases, reduced motion on and off: no overflow, tap targets, contrast, the
// keyboard path and no motion. axe (QA-09) runs over these sections in the component project (tests/component).
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../../world/gallery';
import { PHASES, TEXT_SIZES, frameQuery } from '$lib/gallery/enc/registry';

test.describe.configure({ mode: 'serial' });

const SECTIONS = ['C15', 'Tag', 'FilterChips'];
const WIDTHS = [390, 320, 1280];

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/enc');
});
test.afterAll(async () => gallery?.stop());

const url = (frame: 'phone' | 'wide', text: 100 | 130, phase: string, reduceMotion: boolean, section: string) =>
	`${gallery.baseURL}/components/enc/frame?${frameQuery({ frame, text, phase: phase as 'peak', reduceMotion, section })}`;

/** What the checks measure in one section, in the page. */
function measure(page: Page, id: string) {
	return page.locator(`section#${id}`).evaluate((sec) => {
		const lum = (c: string) => {
			const [r, g, b] = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map((v) => {
				const s = Number(v) / 255;
				return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
			});
			return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
		};
		/** The first opaque background at or above `el`. */
		const bgOf = (el: Element | null): string => {
			for (let e = el; e; e = e.parentElement) {
				const bg = getComputedStyle(e).backgroundColor;
				if (bg && !/rgba\(.*, 0\)$/.test(bg) && bg !== 'transparent') return bg;
			}
			return getComputedStyle(document.documentElement).backgroundColor;
		};
		const ratio = (el: Element) => {
			const [a, b] = [lum(getComputedStyle(el).color), lum(bgOf(el))].sort((x, y) => y - x);
			return (a! + 0.05) / (b! + 0.05);
		};
		const parts = [...sec.querySelectorAll('.tag, [data-slot="toggle-group-item"]')];
		return {
			count: parts.length,
			overflow: sec.scrollWidth > sec.clientWidth + 1 || parts.some((p) => p.scrollWidth > p.clientWidth + 1),
			offscreen: parts.some((p) => p.getBoundingClientRect().right > document.documentElement.clientWidth + 1),
			longLabels: [...sec.querySelectorAll('.tag')]
				.map((p) => (p.textContent ?? '').trim())
				.filter((s) => [...s].length > 18),
			lowContrast: parts
				.map((p) => ({ text: (p.textContent ?? '').trim(), r: ratio(p) }))
				.filter((p) => p.r < 4.5)
				.map((p) => `${p.text} ${p.r.toFixed(2)}`),
			smallChips: [...sec.querySelectorAll('[data-slot="toggle-group-item"]')]
				.map((p) => p.getBoundingClientRect())
				.filter((r) => r.height < 44 || r.width < 44).length,
			moving: document.getAnimations().filter((a) => sec.contains((a.effect as KeyframeEffect | null)?.target ?? null))
				.length
		};
	});
}

// One test per width and text size: each frame load pulls every gallery section in dev (Frame.svelte), so all 108
// loads in one test outgrew its budget as the gallery grew (#2898).
for (const width of WIDTHS)
	for (const text of TEXT_SIZES)
		test(`QA-08 at ${width}, ${text} %: every C15 state renders with no overflow, readable contrast, 44 px chips and no motion`, async ({
			page
		}) => {
			test.setTimeout(120_000);
			const errors: string[] = [];
			page.on('pageerror', (e) => errors.push(e.message));
			await gallery.open(page, '/components/enc/frame?section=Tag', 'section#Tag');
			const frame = width === 1280 ? 'wide' : 'phone';
			await page.setViewportSize({ width, height: 844 });
			for (const phase of PHASES)
				for (const reduceMotion of [false, true])
					for (const id of SECTIONS) {
						const where = `${id} ${width} ${text}% ${phase}${reduceMotion ? ' reduced' : ''}`;
						await page.goto(url(frame, text, phase, reduceMotion, id), { waitUntil: 'networkidle' });
						await page.locator(`section#${id}`).waitFor();
						const m = await measure(page, id);
						expect(m.count, where).toBeGreaterThan(0);
						expect(m, where).toMatchObject({
							overflow: false,
							offscreen: false,
							longLabels: [],
							lowContrast: [],
							smallChips: 0,
							moving: 0
						});
					}
			expect(errors).toEqual([]);
		});

test('Tag: all six variants render, each with its own surface', async ({ page }) => {
	await page.goto(url('phone', 100, 'peak', false, 'Tag'), { waitUntil: 'networkidle' });
	const variants = await page
		.locator('section#Tag .tag')
		.evaluateAll((els) => els.map((e) => [e.getAttribute('data-variant'), getComputedStyle(e).backgroundColor]));
	const kinds = new Map(variants.map(([v, bg]) => [v, bg]));
	expect([...kinds.keys()].sort()).toEqual(['host', 'info', 'neutral', 'no', 'ok', 'warn']);
	expect(new Set(['info', 'no', 'ok', 'warn'].map((k) => kinds.get(k))).size).toBe(4);
	await expect(page.locator('section#Tag .tag[data-variant="host"]')).toHaveCSS('border-top-style', 'solid');
});

test('FilterChips: one group named "Show", one pressed chip with a check, and the keyboard path picks another', async ({
	page
}) => {
	await page.goto(url('phone', 100, 'peak', false, 'FilterChips'), { waitUntil: 'networkidle' });
	const first = page.locator('[data-state-name="all"]');
	const group = first.getByRole('group', { name: 'Show' });
	await expect(group).toBeVisible();
	const all = group.getByRole('radio', { name: /^All 24/ });
	const ready = group.getByRole('radio', { name: /^Ready now 9/ });
	await expect(all).toHaveAttribute('aria-checked', 'true');
	await expect(all.locator('svg')).toHaveCount(1);
	await expect(ready.locator('svg')).toHaveCount(0);
	// Tab into the group lands on the pressed chip; the arrow moves; Space picks.
	await page.locator('body').press('Tab');
	for (let i = 0; i < 10 && !(await all.evaluate((el) => el === document.activeElement)); i++)
		await page.keyboard.press('Tab');
	await expect(all).toBeFocused();
	await page.keyboard.press('ArrowRight');
	await expect(ready).toBeFocused();
	await page.keyboard.press('Space');
	await expect(ready).toHaveAttribute('aria-checked', 'true');
	await expect(ready.locator('svg')).toHaveCount(1);
	await expect(all).toHaveAttribute('aria-checked', 'false');
	// Pressing the pressed chip again keeps it: a filter always has a value.
	await ready.click();
	await expect(ready).toHaveAttribute('aria-checked', 'true');
});
