// C4 BROWSE TILE in the /components/enc gallery (02 C4, QA-08): every state renders at 390 and 1280, 100 and 130 %,
// in all three phases and with motion on and off, without overflow, with 44 px targets, readable text, a keyboard
// path and reduced motion honoured. axe (QA-09) runs over every section once the DS-010 project lands.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../../world/gallery';
import { FRAMES, PHASES, TEXT_SIZES, frameQuery } from '$lib/gallery/enc/registry';

test.describe.configure({ mode: 'serial' });

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/enc');
});
test.afterAll(async () => gallery?.stop());

const C4 = 'section#C4';
const tiles = (page: Page) => page.locator(`${C4} .tile`);

async function openC4(page: Page, q: Parameters<typeof frameQuery>[0]) {
	await page.goto(`${gallery.baseURL}/components/enc/frame?${frameQuery(q)}`, { waitUntil: 'networkidle' });
	await page.locator(C4).waitFor();
}

/** WCAG contrast of an element's text against the tile it sits on; both colours are opaque tokens. */
function contrastOf(page: Page, selector: string) {
	return page.locator(selector).evaluateAll((els) => {
		const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
		const lum = ([r, g, b]: number[]) => {
			const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
			return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
		};
		return els.map((el) => {
			const tile = el.closest('.tile')!;
			const [a, b] = [lum(rgb(getComputedStyle(el).color)), lum(rgb(getComputedStyle(tile).backgroundColor))];
			return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
		});
	});
}

test('QA-08: every C4 state, at 390 and 1280, 100 and 130 %, three phases, motion on and off: no overflow, 44 px targets, readable', async ({
	page
}) => {
	test.setTimeout(180_000);
	const seen: string[] = [];
	page.on('pageerror', (e) => seen.push(e.message));
	await gallery.open(page, `/components/enc/frame?section=C4`, C4);
	for (const frame of ['phone', 'wide'] as const) {
		await page.setViewportSize({ width: FRAMES[frame].width, height: FRAMES[frame].height });
		for (const text of TEXT_SIZES)
			for (const phase of PHASES)
				for (const reduceMotion of [false, true]) {
					const q = { frame, text, phase, reduceMotion, section: 'C4' };
					await openC4(page, q);
					const at = frameQuery(q);
					await expect(tiles(page), at).toHaveCount(7);
					const boxes = await tiles(page).evaluateAll((els) =>
						els.map((el) => {
							const r = el.getBoundingClientRect();
							const label = el.querySelector('.label')!;
							return {
								w: r.width,
								h: r.height,
								right: r.right,
								overflowX: el.scrollWidth > el.clientWidth + 1,
								// Never truncated: the whole label sits inside the tile, and nothing hides what spills.
								clipped:
									label.getBoundingClientRect().bottom > r.bottom ||
									getComputedStyle(label).overflow !== 'visible' ||
									getComputedStyle(label).textOverflow !== 'clip',
								duration: getComputedStyle(el).transitionDuration
							};
						})
					);
					const width = await page.evaluate(() => document.documentElement.clientWidth);
					for (const b of boxes) {
						expect(b.w, at).toBeGreaterThanOrEqual(44);
						expect(b.h, at).toBeGreaterThanOrEqual(44);
						expect(b.right, at).toBeLessThanOrEqual(width);
						expect(b.overflowX, at).toBe(false);
						expect(b.clipped, at).toBe(false);
						expect(b.duration === '0s', at).toBe(reduceMotion);
					}
					for (const ratio of await contrastOf(page, `${C4} .label`)) expect(ratio, at).toBeGreaterThanOrEqual(4.5);
					for (const ratio of await contrastOf(page, `${C4} .caption`)) expect(ratio, at).toBeGreaterThanOrEqual(4.5);
				}
	}
	expect(seen).toEqual([]);
});

test('02 C4: a 24-character crate name wraps onto two lines and is never cut', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 700 });
	await openC4(page, { frame: 'phone', text: 130, phase: 'peak', reduceMotion: false, section: 'C4' });
	const label = page.locator(`${C4} .label`, { hasText: 'Last call, slow and sad!' });
	await expect(label).toHaveText('Last call, slow and sad!');
	const lines = await label.evaluate((el) => Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)));
	expect(lines).toBeGreaterThanOrEqual(2);
});

test('QA-08: keyboard path: links, then the choices; Enter picks one; the disabled one stays focusable and does nothing', async ({
	page
}) => {
	await openC4(page, { frame: 'phone', text: 100, phase: 'peak', reduceMotion: false, section: 'C4' });
	await page.locator('body').focus();
	const order: string[] = [];
	for (let i = 0; i < 7; i++) {
		await page.keyboard.press('Tab');
		order.push(await page.evaluate(() => document.activeElement?.querySelector('.label')?.textContent ?? ''));
	}
	expect(order).toEqual(['Belters', 'Duets', 'Warm-up', 'Last call, slow and sad!', 'Belters', 'Duets', 'Quiet ones']);

	const choice = (name: string) => page.locator(`${C4} button.tile`, { hasText: name });
	await expect(choice('Belters')).toHaveAttribute('aria-pressed', 'true');
	await choice('Duets').focus();
	await page.keyboard.press('Enter');
	await expect(choice('Duets')).toHaveAttribute('aria-pressed', 'true');
	await expect(choice('Belters')).toHaveAttribute('aria-pressed', 'false');

	await expect(choice('Quiet ones')).toHaveAttribute('aria-disabled', 'true');
	await choice('Quiet ones').focus();
	await page.keyboard.press('Space');
	await expect(choice('Quiet ones')).toHaveAttribute('aria-pressed', 'false');
	await expect(choice('Duets')).toHaveAttribute('aria-pressed', 'true');
});

test('02 C4: a link tile is an <a>, a choice is a <button aria-pressed>, and the pressed one wears the pressed tube', async ({
	page
}) => {
	await openC4(page, { frame: 'phone', text: 100, phase: 'peak', reduceMotion: false, section: 'C4' });
	await expect(page.locator(`${C4} a.tile[href]`)).toHaveCount(4);
	await expect(page.locator(`${C4} button.tile[aria-pressed]`)).toHaveCount(3);
	const borders = await page
		.locator(`${C4} button.tile`)
		.evaluateAll((els) => els.slice(0, 2).map((el) => parseFloat(getComputedStyle(el).borderTopWidth)));
	expect(borders[0]).toBeGreaterThan(borders[1]!);
});
