// C7 SINGER CHIP, BUBBLES AND SLOTPICKER in the /components/enc gallery (02 C7, C-SLOT-01, DS-06, QA-08): every
// state renders at 390 and 1280, 100 and 130 %, in all three phases and with motion on and off, without overflow,
// with 44 px targets, readable text, a keyboard path and reduced motion honoured. axe (QA-09) runs over every
// section once the DS-010 project lands.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../../world/gallery';
import { FRAMES, PHASES, TEXT_SIZES, frameQuery, type FrameParams } from '$lib/gallery/enc/registry';

test.describe.configure({ mode: 'serial' });

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/enc');
});
test.afterAll(async () => gallery?.stop());

const C7 = 'section#C7';
const PICKER = 'section#SlotPicker';
/** The plain picker; the `named` one (G-30) follows it. */
const PLAIN = `${PICKER} [data-state="picker"]`;
const names = ['Pink', 'Cyan', 'Orange', 'Lilac', 'Lime', 'Gold', 'Tomato', 'Sky', 'Mint', 'Violet'];
const base: FrameParams = { frame: 'phone', text: 100, phase: 'peak', reduceMotion: false, section: null };

async function open(page: Page, q: FrameParams) {
	await page.goto(`${gallery.baseURL}/components/enc/frame?${frameQuery(q)}`, { waitUntil: 'networkidle' });
	await page.locator(q.section ? `section#${q.section}` : C7).waitFor();
}

/** WCAG contrast of each element's text against the nearest ancestor-or-self with an opaque background. */
function contrastOf(page: Page, selector: string) {
	return page.locator(selector).evaluateAll((els) => {
		const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
		const lum = ([r, g, b]: number[]) => {
			const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
			return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
		};
		const bg = (el: Element | null): number[] => {
			for (let n = el; n; n = n.parentElement) {
				const c = rgb(getComputedStyle(n).backgroundColor);
				if (c.length === 3 || c[3] === 1) return c.slice(0, 3);
			}
			return [0, 0, 0];
		};
		return els.map((el) => {
			const [a, b] = [lum(rgb(getComputedStyle(el).color)), lum(bg(el))];
			return { text: el.textContent, ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
		});
	});
}

test('QA-08: every C7 and SlotPicker state, at 390 and 1280, 100 and 130 %, three phases, motion on and off: no overflow, 44 px targets, readable', async ({
	page
}) => {
	test.setTimeout(240_000);
	const seen: string[] = [];
	page.on('pageerror', (e) => seen.push(e.message));
	await gallery.open(page, '/components/enc/frame?section=C7', C7);
	for (const frame of ['phone', 'wide'] as const) {
		await page.setViewportSize({ width: FRAMES[frame].width, height: FRAMES[frame].height });
		for (const text of TEXT_SIZES)
			for (const phase of PHASES)
				for (const reduceMotion of [false, true]) {
					const q = { frame, text, phase, reduceMotion, section: null };
					await open(page, q);
					const at = frameQuery(q);
					const width = await page.evaluate(() => document.documentElement.clientWidth);
					for (const sel of [C7, PICKER]) {
						const s = await page.locator(sel).evaluate((el) => ({
							over: el.scrollWidth > el.clientWidth + 1,
							right: Math.max(...[...el.querySelectorAll('*')].map((c) => c.getBoundingClientRect().right))
						}));
						expect(s.over, `${sel} ${at}`).toBe(false);
						expect(s.right, `${sel} ${at}`).toBeLessThanOrEqual(width);
					}
					const swatches = await page.locator(`${PICKER} button`).evaluateAll((els) =>
						els.map((el) => {
							const r = el.getBoundingClientRect();
							return { w: r.width, h: r.height, duration: getComputedStyle(el).transitionDuration };
						})
					);
					expect(swatches, at).toHaveLength(10);
					for (const b of swatches) {
						expect(b.w, at).toBeGreaterThanOrEqual(44);
						expect(b.h, at).toBeGreaterThanOrEqual(44);
						expect(b.duration === '0s', at).toBe(reduceMotion);
					}
					const texts = [
						...(await contrastOf(page, `${C7} .name`)),
						...(await contrastOf(page, `${C7} .more`)),
						...(await contrastOf(page, `${PICKER} .who`))
					];
					for (const c of texts) expect(c.ratio, `${c.text} ${at}`).toBeGreaterThanOrEqual(4.5);
				}
	}
	expect(seen).toEqual([]);
});

test('DS-06: every colour disc sits beside a visible name, and every bubble carries its name', async ({ page }) => {
	await open(page, { ...base, section: 'C7' });
	// A blank chip (G-01, no name typed yet) is a dashed swatch with no name: the field's label says it (#5195).
	const chips = await page.locator(`${C7} :not([data-state="blank"]) > .chip`).evaluateAll((els) =>
		els.map((el) => {
			const name = el.querySelector('.name') as HTMLElement;
			return { name: name.textContent?.trim(), visible: name.offsetWidth > 0 };
		})
	);
	expect(chips.length).toBeGreaterThanOrEqual(10);
	for (const c of chips) {
		expect(c.name).toBeTruthy();
		expect(c.visible).toBe(true);
	}
	const bubbles = page.locator(`${C7} [data-state="bubbles"] .bubble`);
	await expect(bubbles).toHaveCount(4);
	await expect(bubbles.locator('[aria-hidden="true"]')).toHaveText(['T', 'J', 'P', 'S']);
	await expect(bubbles.locator('.vh')).toHaveText(['Theo', 'Jo', 'Priya', 'Sam']);
});

test('02 C7: you, host, away, blank, large and a truncated long name', async ({ page }) => {
	await open(page, { ...base, section: 'C7' });
	const state = (s: string) => page.locator(`${C7} [data-state="${s}"] .chip`);
	await expect(state('you').locator('.name')).toHaveText('You');
	await expect(state('host').locator('.host')).toHaveText('Host');
	await expect(state('away').locator('.away-word')).toHaveText('Away');
	await expect(state('away')).toHaveCSS('border-top-style', 'dashed');
	await expect(state('blank').locator('.name')).toHaveCount(0);
	await expect(state('blank').locator('i')).toHaveText('');
	const [md, lg] = await Promise.all(
		['default', 'large'].map((s) =>
			state(s)
				.first()
				.locator('i')
				.evaluate((el) => el.clientWidth)
		)
	);
	expect(lg!).toBeGreaterThan(md!);
	const long = state('truncate').locator('.name');
	await expect(long).toHaveText('Bartholomew-Jane');
	expect(await long.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
	await expect(long).toHaveCSS('text-overflow', 'ellipsis');
});

test('02 C7: a stack shows at most 8 bubbles, overlapped, then "+ n more" from the real headcount', async ({
	page
}) => {
	await open(page, { ...base, section: 'C7' });
	const stack = page.locator(`${C7} [data-state="bubbles-more"]`);
	await expect(stack.locator('.bubble')).toHaveCount(8);
	await expect(stack.locator('.more')).toHaveText('+ 6 more');
	const [a, b] = await stack.locator('li').evaluateAll((els) => els.slice(0, 2).map((e) => e.getBoundingClientRect()));
	expect(b!.left).toBeLessThan(a!.right);
	await expect(page.locator(`${C7} [data-state="bubbles"] .more`)).toHaveCount(0);
});

test('C-SLOT-01: a labelled group of 10 pressed-state buttons; each names its colour, a taken one who has it', async ({
	page
}) => {
	await open(page, { ...base, section: 'SlotPicker' });
	const group = page.locator(PLAIN).getByRole('group', { name: 'Your colour' });
	await expect(group.getByRole('button')).toHaveCount(10);
	await expect(group.getByRole('button', { name: 'Cyan, Jo has it too' })).toHaveAttribute('aria-pressed', 'false');
	await expect(group.getByRole('button', { name: 'Lilac, Priya has it too' })).toHaveAttribute('aria-pressed', 'true');
	await expect(group.getByRole('button', { name: 'Pink', exact: true })).toHaveText('S');
	// G-01 §3: the colour's name under each swatch, who has it under that ("Jo too", R5-03).
	await expect(page.locator(`${PLAIN} .who:not(.holder)`)).toHaveText(names);
	await expect(page.locator(`${PLAIN} .holder`)).toHaveText(['Jo too', 'Priya too', 'Maximilianna Lee too']);
	await expect(page.locator(`${PLAIN} button[aria-pressed="true"] .tick`)).toHaveCount(1);
	const glow = await page
		.locator(`${PLAIN} button`)
		.evaluateAll((els) => els.map((e) => getComputedStyle(e).boxShadow !== 'none'));
	expect(glow.filter(Boolean)).toHaveLength(1);
});

test('QA-08: keyboard path walks the 10 colours in order; Enter and Space pick, taken or not (R9)', async ({
	page
}) => {
	await open(page, { ...base, section: 'SlotPicker' });
	await page.locator('body').focus();
	const order: string[] = [];
	for (let i = 0; i < 10; i++) {
		await page.keyboard.press('Tab');
		order.push(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')?.split(',')[0] ?? ''));
	}
	expect(order).toEqual(names);
	const pressed = page.locator(`${PLAIN} button[aria-pressed="true"]`);
	await page.locator(`${PLAIN} button`).nth(1).focus();
	await page.keyboard.press('Enter');
	await expect(pressed).toHaveAttribute('aria-label', 'Cyan, Jo has it too');
	await page.locator(`${PLAIN} button`).nth(6).focus();
	await page.keyboard.press('Space');
	await expect(pressed).toHaveAttribute('aria-label', 'Tomato');
	await expect(page.locator(`${PICKER} [data-state="picker"]`)).toHaveAttribute('data-value', '7');
});
