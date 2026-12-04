// C14 QR BLOCK in the /components/enc gallery (02 C14, TV-18, QA-08): every phone state renders at 390 and 1280,
// 100 and 130 %, in all three phases and with motion on and off, without overflow, with 44 px targets, readable
// text, a keyboard path and reduced motion honoured; the squares stay ink on paper. axe (QA-09) runs over every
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

const C14 = 'section#C14';
const STATES = ['default', 'waiting', 'copied', 'success', 'expired', 'loading', 'error'];
const base: FrameParams = { frame: 'phone', text: 100, phase: 'peak', reduceMotion: false, section: 'C14' };
const row = (page: Page, s: string) => page.locator(`${C14} [data-state="${s}"]`);

async function open(page: Page, q: FrameParams) {
	await page.goto(`${gallery.baseURL}/components/enc/frame?${frameQuery(q)}`, { waitUntil: 'networkidle' });
	await page.locator(C14).waitFor();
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

test('QA-08: every C14 state, at 390 and 1280, 100 and 130 %, three phases, motion on and off: no overflow, 44 px targets, readable', async ({
	page
}) => {
	test.setTimeout(240_000);
	const seen: string[] = [];
	page.on('pageerror', (e) => seen.push(e.message));
	await gallery.open(page, '/components/enc/frame?section=C14', C14);
	for (const frame of ['phone', 'wide'] as const) {
		await page.setViewportSize({ width: FRAMES[frame].width, height: FRAMES[frame].height });
		for (const text of TEXT_SIZES)
			for (const phase of PHASES)
				for (const reduceMotion of [false, true]) {
					const q = { frame, text, phase, reduceMotion, section: 'C14' };
					await open(page, q);
					const at = frameQuery(q);
					expect(
						await page.locator(`${C14} [data-state]`).evaluateAll((els) => els.map((e) => e.dataset.state))
					).toEqual(STATES);
					const width = await page.evaluate(() => document.documentElement.clientWidth);
					const s = await page.locator(C14).evaluate((el) => ({
						over: el.scrollWidth > el.clientWidth + 1,
						right: Math.max(...[...el.querySelectorAll('*')].map((c) => c.getBoundingClientRect().right))
					}));
					expect(s.over, at).toBe(false);
					expect(s.right, at).toBeLessThanOrEqual(width);
					for (const b of await page
						.locator(`${C14} button`)
						.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()))) {
						expect(b.width, at).toBeGreaterThanOrEqual(44);
						expect(b.height, at).toBeGreaterThanOrEqual(44);
					}
					for (const c of await contrastOf(page, `${C14} :is(.code, .caption, .url, .stat, .ovl)`))
						expect(c.ratio, `${c.text} ${at}`).toBeGreaterThanOrEqual(4.5);
					const flicker = await row(page, 'success')
						.locator('.plate')
						.evaluate((el) => getComputedStyle(el).animationDuration);
					expect(flicker === '0s', at).toBe(reduceMotion);
				}
	}
	expect(seen).toEqual([]);
});

test('TV-18: the squares are ink on paper in every state, with no glow, filter or tint; only success and expired overlay them', async ({
	page
}) => {
	await open(page, base);
	const qrs = await page.locator(`${C14} svg.qr`).evaluateAll((els) =>
		els.map((svg) => {
			const path = svg.querySelector('path')!;
			const cs = getComputedStyle(svg);
			return {
				state: svg.closest<HTMLElement>('[data-state]')?.dataset.state,
				ink: getComputedStyle(path).fill,
				paper: cs.backgroundColor,
				clean: cs.boxShadow === 'none' && cs.filter === 'none' && cs.opacity === '1',
				overlaid: svg.parentElement!.querySelector('.ovl') !== null
			};
		})
	);
	expect(qrs.map((q) => q.state)).toEqual(STATES.filter((s) => s !== 'loading'));
	const ink = await page.evaluate(() => {
		const probe = document.createElement('i');
		document.querySelector('[data-ui="enc"]')!.append(probe);
		probe.style.color = 'var(--enc-color-text-on-paper)';
		probe.style.backgroundColor = 'var(--enc-color-text-primary)';
		const cs = getComputedStyle(probe);
		const out = { ink: cs.color, paper: cs.backgroundColor };
		probe.remove();
		return out;
	});
	for (const q of qrs) {
		expect(q.ink, q.state).toBe(ink.ink);
		expect(q.paper, q.state).toBe(ink.paper);
		expect(q.clean, q.state).toBe(true);
		expect(q.overlaid, q.state).toBe(q.state === 'success' || q.state === 'expired');
	}
	const quiet = await row(page, 'default').locator('svg.qr').getAttribute('viewBox');
	expect(quiet?.startsWith('-4 -4 ')).toBe(true);
});

test('02 C14: the code sits beside the QR as text; a room code splits 4 + 2, a screen code does not', async ({
	page
}) => {
	await open(page, base);
	await expect(row(page, 'default').locator('.code')).toHaveText('PINE 42');
	await expect(row(page, 'default').getByRole('img', { name: 'QR code for PINE 42' })).toBeVisible();
	await expect(row(page, 'default').locator('.url')).toHaveText('encore.local');
	await expect(row(page, 'waiting').locator('.code')).toHaveText('TV-2');
	await expect(row(page, 'waiting').locator('.caption')).toHaveText('Screen code');
	await expect(row(page, 'waiting').locator('.stat')).toHaveText('Waiting for the screen…');
	await expect(row(page, 'copied').getByRole('status')).toHaveText('Link copied');
	await expect(row(page, 'success').locator('.ovl')).toHaveText('Added');
	await expect(row(page, 'success').getByRole('status')).toHaveText('Kitchen tablet is on');
	await expect(row(page, 'expired').locator('.ovl')).toHaveText('Code expired');
	await expect(row(page, 'expired').locator('.code')).toHaveCSS('text-decoration-line', 'line-through');
	await expect(row(page, 'expired').locator('.code .vh')).toHaveText('PINE 42, expired');
	await expect(row(page, 'loading').getByRole('status')).toHaveText('Making a code…');
	await expect(row(page, 'loading').locator('svg.qr')).toHaveCount(0);
	await expect(row(page, 'error').locator('.plate')).toHaveCSS('box-shadow', 'none');
});

test('QA-08: keyboard path: Copy link, then Show a new code; Enter acts on each', async ({ page }) => {
	await open(page, base);
	await page.locator('body').focus();
	const order: string[] = [];
	for (let i = 0; i < 4; i++) {
		await page.keyboard.press('Tab');
		order.push(await page.evaluate(() => document.activeElement?.textContent?.trim() ?? ''));
	}
	expect(order).toEqual(['Copy link', 'Copy link', 'Link copied', 'Show a new code']);
	await row(page, 'waiting').getByRole('button', { name: 'Copy link' }).focus();
	await page.keyboard.press('Enter');
	await expect(row(page, 'waiting').getByRole('status')).toHaveText('Link copied');
	await row(page, 'expired').getByRole('button', { name: 'Show a new code' }).focus();
	await page.keyboard.press('Enter');
	await expect(row(page, 'expired').locator('.code')).toHaveText('PINE 42');
	await expect(row(page, 'expired').locator('.ovl')).toHaveCount(0);
});
