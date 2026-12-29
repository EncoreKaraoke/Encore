// C10 CHEER CONTROL in the /components/enc gallery (02 C10, D-06, QA-08): every state renders at 390 and 1280, three
// phases and motion on and off, with no cut label or overflow, 44 px targets, readable text, a keyboard
// path, and the pulse and flash still under reduced motion. axe (QA-09) runs over every section once DS-010 lands.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../../world/gallery';
import { FRAMES, PHASES, frameQuery } from '$lib/gallery/enc/registry';

test.describe.configure({ mode: 'serial' });

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/enc');
});
test.afterAll(async () => gallery?.stop());

const C10 = 'section#C10';
const state = (page: Page, s: string) => page.locator(`${C10} [data-state="${s}"]`);

async function openC10(page: Page, q: Parameters<typeof frameQuery>[0]) {
	await page.goto(`${gallery.baseURL}/components/enc/frame?${frameQuery(q)}`, { waitUntil: 'networkidle' });
	await page.locator(C10).waitFor();
}

test('QA-08: every C10 state at 390 and 1280, three phases, motion on and off', async ({ page }) => {
	test.setTimeout(180_000);
	const seen: string[] = [];
	page.on('pageerror', (e) => seen.push(e.message));
	await gallery.open(page, `/components/enc/frame?section=C10`, C10);
	for (const frame of ['phone', 'wide'] as const) {
		await page.setViewportSize({ width: FRAMES[frame].width, height: FRAMES[frame].height });
		for (const phase of PHASES)
			for (const reduceMotion of [false, true]) {
				const q = { frame, phase, reduceMotion, section: 'C10' };
				await openC10(page, q);
				const at = frameQuery(q);
				await expect(state(page, 'open').locator('button'), at).toHaveCount(6);
				await expect(state(page, 'closed').locator('button'), at).toHaveCount(2);
				await expect(state(page, 'off').locator('button'), at).toHaveCount(0);
				// NEW-08: no "Nice!" rest any more.
				await expect(page.locator(`${C10} [data-state="resting"]`), at).toHaveCount(0);
				const width = await page.evaluate(() => document.documentElement.clientWidth);
				const buttons = await page.locator(`${C10} button`).evaluateAll((els) =>
					els.map((el) => {
						const r = el.getBoundingClientRect();
						const span = el.querySelector('span');
						const cs = getComputedStyle(el, '::after');
						return {
							w: r.width,
							h: r.height,
							right: r.right,
							cut: !!span && span.scrollWidth > span.clientWidth + 1,
							overflowX: el.scrollWidth > el.clientWidth + 1,
							animation: cs.animationDuration,
							pulsing: el.hasAttribute('data-pulse')
						};
					})
				);
				for (const b of buttons) {
					expect(b.w, at).toBeGreaterThanOrEqual(44);
					expect(b.h, at).toBeGreaterThanOrEqual(44);
					expect(b.right, at).toBeLessThanOrEqual(width);
					expect(b.cut, at).toBe(false);
					expect(b.overflowX, at).toBe(false);
					if (b.pulsing) expect(b.animation === '0s', at).toBe(reduceMotion);
				}
			}
	}
	expect(seen).toEqual([]);
});

/** How many of the open second row's buttons sit on each line, top to bottom. */
async function rowShape(page: Page): Promise<number[]> {
	const tops = await state(page, 'open')
		.locator('.rxmore-row .rx')
		.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
	const lines = new Map<number, number>();
	for (const t of tops) lines.set(t, (lines.get(t) ?? 0) + 1);
	return [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, n]) => n);
}

test('G-27: the second row is 4 across or 2 × 2, never 3 + 1', async ({ page }) => {
	for (const w of [390, 320]) {
		await page.setViewportSize({ width: w, height: 844 });
		await openC10(page, { frame: 'phone', phase: 'peak', reduceMotion: false, section: 'C10' });
		const shape = await rowShape(page);
		expect([[4], [2, 2]], `${w} px: ${shape.join(' + ')}`).toContainEqual(shape);
	}
});

test('02 C10: the room pulse lands on Clap, and on +4 while the reaction is folded away', async ({ page }) => {
	// The pulse lasts motion.duration.ui, so record every element that ever carries it.
	await page.addInitScript(() => {
		const seen: string[] = ((window as unknown as { pulses: string[] }).pulses = []);
		new MutationObserver((records) => {
			for (const r of records) {
				const el = r.target as HTMLElement;
				if (!el.hasAttribute('data-pulse')) continue;
				const where = el.closest('[data-state]')?.getAttribute('data-state');
				seen.push(`${where}:${el.dataset.rx ?? 'more'}`);
			}
		}).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-pulse'] });
	});
	await openC10(page, { frame: 'phone', phase: 'peak', reduceMotion: false, section: 'C10' });
	await expect
		.poll(() => page.evaluate(() => (window as unknown as { pulses: string[] }).pulses))
		.toEqual(expect.arrayContaining(['room-clap:clap', 'room-folded:more']));
	const pulses = await page.evaluate(() => (window as unknown as { pulses: string[] }).pulses);
	expect(pulses.filter((p) => p.startsWith('closed') || p.startsWith('open'))).toEqual([]);
});

test('QA-08: contrast of every label is at least 4.5:1 on its button', async ({ page }) => {
	await openC10(page, { frame: 'phone', phase: 'peak', reduceMotion: false, section: 'C10' });
	// Offline's disabled buttons are inactive controls, which WCAG 1.4.3 leaves out.
	const ratios = await page.locator(`${C10} button:not(:disabled) span`).evaluateAll((els) => {
		const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
		const lum = ([r, g, b]: number[]) => {
			const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
			return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
		};
		return els.map((el) => {
			const btn = el.closest('button')!;
			const [a, b] = [lum(rgb(getComputedStyle(el).color)), lum(rgb(getComputedStyle(btn).backgroundColor))];
			return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
		});
	});
	expect(ratios.length).toBeGreaterThan(0);
	for (const r of ratios) expect(r).toBeGreaterThanOrEqual(4.5);
});

test('QA-08, AT-CH-05: keyboard path: Clap, +4 opens the other four, each sends once, and fast taps all send', async ({
	page
}) => {
	await openC10(page, { frame: 'phone', phase: 'peak', reduceMotion: false, section: 'C10' });
	const closed = state(page, 'closed');
	const more = closed.locator('.rxmore');
	await expect(more).toHaveAttribute('aria-expanded', 'false');
	await more.focus();
	await page.keyboard.press('Enter');
	await expect(more).toHaveAttribute('aria-expanded', 'true');
	await expect(closed.locator('button')).toHaveCount(6);
	await page.keyboard.press('Tab');
	await expect(page.locator(':focus')).toHaveAttribute('data-rx', 'love');
	await page.keyboard.press('Enter');
	await expect(page.locator(`${C10} output`)).toHaveAttribute('data-sent', 'love');
	await expect(closed.getByRole('status')).toHaveText('Sent: Love');

	const clap = closed.locator('[data-rx="clap"]');
	await clap.focus();
	// NEW-08: five fast taps all send (batched, each op carrying `n`); the badge counts, the name holds still (#6285).
	for (let i = 0; i < 5; i++) await page.keyboard.press('Enter');
	await expect(page.locator(`${C10} output`)).toHaveAttribute('data-sent', 'love clap clap clap clap clap');
	await expect(clap.locator('[data-combo-badge]')).toHaveText('×5');
	await expect(clap).toHaveAccessibleName('Clap for Theo');
	// AT-CH-06: 1.5 s on, the combo ends.
	await expect(clap.locator('[data-combo-badge]')).toHaveCount(0, { timeout: 3_000 });
	await expect(clap).toHaveAccessibleName('Clap for Theo');
});
