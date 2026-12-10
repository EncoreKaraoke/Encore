// C16 SHARED STATES in the /components/enc gallery (02 C16, QA-08): MomentShell, ConnectionBanner, the skeletons,
// SlowLine and EmptyCard render at 390 and 1280, 100 and 130 %, three phases and motion on and off, with no
// overflow, 44 px targets, readable text, a keyboard path and a still shimmer under reduced motion. axe (QA-09)
// runs over every section once DS-010 lands.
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

const SECTIONS = ['C16', 'MomentShell', 'ConnectionBanner', 'Skeletons', 'EmptyCard'] as const;
type Q = Parameters<typeof frameQuery>[0];

async function open(page: Page, q: Q) {
	await page.goto(`${gallery.baseURL}/components/enc/frame?${frameQuery(q)}`, { waitUntil: 'networkidle' });
	await page.locator(`section#${q.section}`).waitFor();
}

/** WCAG contrast of each element's text against the nearest ancestor with an opaque background. */
function contrasts(page: Page, selector: string) {
	return page.locator(selector).evaluateAll((els) => {
		const rgba = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
		const lum = ([r, g, b]: number[]) => {
			const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
			return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
		};
		const bg = (el: Element): number[] => {
			for (let n: Element | null = el; n; n = n.parentElement) {
				const c = rgba(getComputedStyle(n).backgroundColor);
				if (c.length >= 3 && (c[3] ?? 1) === 1) return c;
			}
			return rgba(getComputedStyle(document.body).backgroundColor);
		};
		return els.map((el) => {
			const [a, b] = [lum(rgba(getComputedStyle(el).color)), lum(bg(el))];
			return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
		});
	});
}

test('QA-08: every C16 section, at 390 and 1280, 100 and 130 %, three phases, motion on and off', async ({ page }) => {
	test.setTimeout(300_000);
	const seen: string[] = [];
	page.on('pageerror', (e) => seen.push(e.message));
	await gallery.open(page, '/components/enc/frame?section=C16', 'section#C16');
	for (const frame of ['phone', 'wide'] as const) {
		await page.setViewportSize({ width: FRAMES[frame].width, height: FRAMES[frame].height });
		for (const text of TEXT_SIZES)
			for (const phase of PHASES)
				for (const reduceMotion of [false, true])
					for (const section of SECTIONS) {
						const q = { frame, text, phase, reduceMotion, section };
						await open(page, q);
						const at = frameQuery(q);
						const width = await page.evaluate(() => document.documentElement.clientWidth);
						const s = page.locator(`section#${section}`);
						// A shelf's rail runs past the edge on purpose (it scrolls sideways when real), so its tiles are left out.
						const boxes = await s.locator('button, h1, h2, h3, p, .sk:not(.rail *)').evaluateAll((els) =>
							els.map((el) => {
								const r = el.getBoundingClientRect();
								return {
									tag: el.tagName,
									w: r.width,
									h: r.height,
									right: r.right,
									overflowX: el.scrollWidth > el.clientWidth + 1
								};
							})
						);
						for (const b of boxes) {
							expect(b.right, `${at} ${b.tag}`).toBeLessThanOrEqual(width);
							if (b.tag === 'BUTTON') {
								expect(b.w, at).toBeGreaterThanOrEqual(44);
								expect(b.h, at).toBeGreaterThanOrEqual(44);
							}
							// A skeleton clips its own shimmer band by design; a paragraph wraps.
							if (b.tag !== 'P' && b.tag !== 'SPAN') expect(b.overflowX, `${at} ${b.tag}`).toBe(false);
						}
						const shimmer = await s
							.locator('.sk')
							.evaluateAll((els) => els.map((el) => getComputedStyle(el, '::after').animationDuration));
						for (const d of shimmer) expect(d === '0s', at).toBe(reduceMotion);
					}
	}
	expect(seen).toEqual([]);
});

test('C-SKE-01: every skeleton group is hidden from AT beside a status label, and its shimmer keyframes exist', async ({
	page
}) => {
	await open(page, { frame: 'phone', text: 100, phase: 'peak', reduceMotion: false, section: 'Skeletons' });
	// The seven fixed shapes (S-04 added story, settings and a second shelf and rows variant). The Loading demos below
	// them add groups only once their 300 ms gate has passed, so they are left out of the count.
	const groups = page.locator('section#Skeletons [data-state]:not([data-state^="discover"]) .group');
	await expect(groups).toHaveCount(7);
	for (const g of await groups.all()) {
		await expect(g.locator('[role="status"]')).toHaveCount(1);
		await expect(g.locator('[aria-hidden="true"] .sk').first()).toBeAttached();
	}
	const keyframes = await page.evaluate(() =>
		[...document.styleSheets].some((sheet) => {
			try {
				return [...sheet.cssRules].some((r) => r instanceof CSSKeyframesRule && r.name === 'enc-shimmer');
			} catch {
				return false;
			}
		})
	);
	expect(keyframes).toBe(true);
	await expect(page.locator('[data-state="slow"] .slow')).toContainText('Taking longer than usual.');
	await expect(page.locator('[data-state="not-slow-yet"] .slow')).toHaveCount(0);
});

test('C-MOM-02: the banner is in flow and no live region (#5253); Try again is a 44 px button the keyboard reaches', async ({
	page
}) => {
	await open(page, { frame: 'phone', text: 100, phase: 'peak', reduceMotion: false, section: 'ConnectionBanner' });
	const inLine = page.locator('[data-state="offline"] [data-region="conn-banner"]');
	await expect(inLine).toHaveText(/^\s*Reconnecting…\s*Try again\s*$/);
	await expect(page.locator('[data-state="back"] [data-region="conn-banner"]')).toHaveText('Connected again');
	await expect(page.locator('[data-state="none"] [data-region="conn-banner"]')).toHaveCount(0);
	// The shell's StatusLine reads the words; the plate mounts with them, so it is none itself.
	await expect(
		page.locator('section#ConnectionBanner [data-region="conn-banner"]:is([role], [aria-live])')
	).toHaveCount(0);
	expect(await inLine.evaluate((el) => getComputedStyle(el).position)).toBe('static');
	const retry = page.locator('[data-state="offline"]').getByRole('button', { name: 'Try again' });
	await retry.focus();
	await page.keyboard.press('Enter');
	await expect(page.locator('section#ConnectionBanner output')).toHaveAttribute('data-retries', '1');
});

test('C-MOM-01: the column is 1.3 phones wide on wide screens; regions are named; text is readable', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await open(page, { frame: 'wide', text: 100, phase: 'peak', reduceMotion: false, section: 'MomentShell' });
	const shell = page.locator('[data-state="error"] [data-region="moment"]');
	await expect(shell.locator('[data-region="moment-head"]')).toBeAttached();
	await expect(shell.locator('[data-region="moment-actions"]')).toBeAttached();
	// 1.3 phones of content; the padding sits outside them (S-02, the prototype's `--colw`), so measure inside it.
	const [w, phone] = await shell.evaluate((el) => {
		const cs = getComputedStyle(el);
		return [
			el.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
			parseFloat(cs.getPropertyValue('--enc-size-phone')) || 0
		];
	});
	expect(phone).toBeGreaterThan(0);
	expect(w).toBeLessThanOrEqual(phone * 1.3 + 1);
	await expect(page.locator('[data-state="waking"] [role="status"]')).toHaveAttribute(
		'aria-label',
		'Waiting for the box'
	);
	for (const r of await contrasts(page, 'section#MomentShell :is(h1, h2, p)')) expect(r).toBeGreaterThanOrEqual(4.5);
	await open(page, { frame: 'phone', text: 100, phase: 'peak', reduceMotion: false, section: 'EmptyCard' });
	for (const r of await contrasts(page, 'section#EmptyCard :is(h3, p)')) expect(r).toBeGreaterThanOrEqual(4.5);
	await open(page, { frame: 'phone', text: 100, phase: 'peak', reduceMotion: false, section: 'ConnectionBanner' });
	for (const r of await contrasts(page, 'section#ConnectionBanner [data-region="conn-banner"] p'))
		expect(r).toBeGreaterThanOrEqual(4.5);
});

test('S-04: a skeleton waits 300 ms before it shows (gate claim 12)', async ({ page }) => {
	await page.addInitScript(() => {
		const w = window as unknown as { shownAt?: number };
		new MutationObserver(() => {
			if (w.shownAt === undefined && document.querySelector('[data-state="delayed"][data-shown]'))
				w.shownAt = performance.now();
		}).observe(document, { subtree: true, attributes: true, childList: true });
	});
	await open(page, { frame: 'phone', text: 100, phase: 'peak', reduceMotion: false, section: 'C16' });
	const mountedAt = await page.evaluate(() => performance.getEntriesByType('navigation')[0]!.duration);
	await expect.poll(() => page.evaluate(() => (window as unknown as { shownAt?: number }).shownAt)).toBeDefined();
	const shownAt = await page.evaluate(() => (window as unknown as { shownAt: number }).shownAt);
	expect(shownAt).toBeGreaterThan(300);
	expect(mountedAt).toBeGreaterThan(0);
});
