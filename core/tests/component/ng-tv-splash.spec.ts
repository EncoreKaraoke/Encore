// ENC-NGTV-003 on the gallery (next-gen tv.md §4 You're up, §7; DL-BLD-331): the splash, hero A. AT-TV-08: no header,
// the singer's colour, "You're up", the name at poster scale, Song · Artist and "Starts in N". AT-TV-09: every line is
// at least 4.5:1 on all ten singer colours, and the mark's initial is the singer's colour. AT-TV-10: reduced motion
// runs no animation; with motion, the flood, the breathing and the sweep run on their tokens' timing. A screenshot
// per variant fails on drift.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { frameQuery } from '$lib/gallery/enc/registry';
import { t } from '$lib/copy/en-tv';

test.describe.configure({ mode: 'default' });

const SECTION = 'NG-TV-splash';
const IDS = ['cyan', 'lilac', 'pink', 'duet', 'long-spaced', 'long-unbroken', 'long'];
const LAST = '[data-part="long"] [data-tv-splash]';
const TV_ROOT = 'html { font-size: min(calc(100vw / 60), calc(100vh / 33.75)) !important; }';

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), `/components/enc/frame?frame=tv&section=${SECTION}`, LAST);
	await context.close();
});
test.afterAll(async () => gallery?.stop());

async function open(page: Page, motion: 'reduce' | 'no-preference' = 'reduce'): Promise<void> {
	await page.emulateMedia({ reducedMotion: motion });
	await page.setViewportSize({ width: 960, height: 540 });
	const q = frameQuery({ frame: 'tv', phase: 'peak', reduceMotion: motion === 'reduce', section: SECTION });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.addStyleTag({ content: TV_ROOT });
	await page.locator(LAST).waitFor();
}

const part = (page: Page, id: string) => page.locator(`[data-part="${id}"] [data-tv-splash]`);

test('AT-TV-08: no header; "You\'re up", the name at poster scale, Song · Artist and "Starts in N"', async ({
	page
}) => {
	await open(page);
	const s = part(page, 'cyan');
	await expect(s.locator('[data-tv-header], header')).toHaveCount(0);
	await expect(s.locator('.kick')).toHaveText(t.tv.splash.kick);
	await expect(s.locator('[data-box="name"] .sign')).toHaveText('Sam');
	await expect(s.locator('[data-song-meta]')).toHaveText(/^\s*Africa\s*Toto\s*$/);
	await expect(s.locator('.starts')).toHaveText(new RegExp(`^\\s*${t.tv.splash.startsIn}\\s*8\\s*$`));
	// Poster scale: the name and its mark take most of the screen's width, and a long name still fits inside it.
	for (const id of ['cyan', 'long']) {
		const [name, screen] = await Promise.all([
			part(page, id).locator('[data-box="name"]').boundingBox(),
			part(page, id).boundingBox()
		]);
		expect(name!.width / screen!.width, id).toBeGreaterThan(0.4);
		expect(name!.x, id).toBeGreaterThanOrEqual(screen!.x);
		expect(name!.x + name!.width, id).toBeLessThanOrEqual(screen!.x + screen!.width);
	}
	// The whole screen is the singer's colour once the flood is in.
	const flood = await s.locator('.flood').boundingBox();
	const box = await s.boundingBox();
	expect(flood!.width).toBeGreaterThan(Math.hypot(box!.width, box!.height));
});

test('a long name, spaced or unbroken, shrinks to fit on one line inside the screen', async ({ page }) => {
	await open(page);
	for (const id of ['long-spaced', 'long-unbroken']) {
		const fit = await part(page, id).evaluate((s) => {
			const o = s.getBoundingClientRect();
			const who = s.querySelector<HTMLElement>('[data-box="name"]')!;
			const sign = s.querySelector<HTMLElement>('.sign')!;
			const r = who.getBoundingClientRect();
			const text = document.createRange();
			text.selectNodeContents(sign);
			return {
				inside: r.left >= o.left && r.right <= o.right,
				lines: text.getClientRects().length,
				clipped: sign.scrollWidth > sign.clientWidth + 0.5,
				px: parseFloat(getComputedStyle(who).fontSize)
			};
		});
		expect(fit.inside, id).toBe(true);
		expect(fit.lines, id).toBe(1);
		expect(fit.clipped, id).toBe(false);
		// Still a poster, well above the 20 px floor at 960.
		expect(fit.px, id).toBeGreaterThanOrEqual(40);
	}
});

test('during the 600 ms wipe the ink lines are never on the dark: the flood is under each before 100 ms', async ({
	page
}) => {
	await open(page, 'no-preference');
	// Sampled every 20 ms from the real animations, paused and seeked. Until the flood's disc is under a line, that
	// line's ground is the old dark screen (`.was`), where ink can't be read; the disc only grows, so once is enough.
	const covered = await part(page, 'cyan').evaluate((s) => {
		const anims = s.getAnimations({ subtree: true });
		const flood = s.querySelector<HTMLElement>('.flood')!;
		const lines = ['kick', 'who', 'sa', 'starts'];
		/** Whether every corner of the line sits inside the flood's disc at this moment. */
		const under = (cls: string) => {
			const f = flood.getBoundingClientRect();
			const [cx, cy, rad] = [f.left + f.width / 2, f.top + f.height / 2, f.width / 2];
			const r = s.querySelector(`.${cls}`)!.getBoundingClientRect();
			return [r.left, r.right].every((x) => [r.top, r.bottom].every((y) => Math.hypot(x - cx, y - cy) <= rad));
		};
		const first: Record<string, number> = {};
		for (let ms = 0; ms <= 600; ms += 20) {
			for (const a of anims) {
				a.pause();
				a.currentTime = ms;
			}
			for (const l of lines) if (first[l] === undefined && under(l)) first[l] = ms;
		}
		return first;
	});
	expect(Object.keys(covered).sort()).toEqual(['kick', 'sa', 'starts', 'who']);
	for (const [line, ms] of Object.entries(covered)) expect(ms, line).toBeLessThan(100);
});

test("AT-TV-09: every line is at least 4.5:1 on all ten singer colours; the mark's initial is the singer's colour", async ({
	page
}) => {
	await open(page);
	const rows = await part(page, 'cyan').evaluate((s) => {
		// Each colour as the screen paints it, through a 1 px canvas, so a token in any colour space reads as sRGB.
		const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
		const rgb = (css: string) => {
			ctx.clearRect(0, 0, 1, 1);
			ctx.fillStyle = css;
			ctx.fillRect(0, 0, 1, 1);
			return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
		};
		const lum = (c: number[]) =>
			c
				.map((v) => v / 255)
				.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
				.reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i]!, 0);
		const ratio = (a: number[], b: number[]) => {
			const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
			return (x! + 0.05) / (y! + 0.05);
		};
		const lines = ['.kick', '.sign', '.ti', '.ar', '.starts'].map((sel) => s.querySelector<HTMLElement>(sel)!);
		const mark = s.querySelector<HTMLElement>('.mark')!;
		const out: { slot: number; worst: number; initial: boolean }[] = [];
		for (let slot = 1; slot <= 10; slot++) {
			const singer = `var(--enc-color-singer-${slot})`;
			s.style.setProperty('--s', singer);
			mark.style.setProperty('--s', singer);
			const flood = rgb(getComputedStyle(s.querySelector('.flood')!).backgroundColor);
			const worst = Math.min(...lines.map((l) => ratio(rgb(getComputedStyle(l).color), flood)));
			const initial = rgb(getComputedStyle(mark).color).join() === flood.join();
			out.push({ slot, worst: Math.round(worst * 100) / 100, initial });
		}
		return out;
	});
	for (const r of rows) {
		expect(r.worst, `singer ${r.slot}`).toBeGreaterThanOrEqual(4.5);
		expect(r.initial, `singer ${r.slot}`).toBe(true);
	}
});

test('AT-TV-10: with reduced motion nothing animates; the light and the count are simply there', async ({ page }) => {
	await open(page, 'reduce');
	const s = part(page, 'cyan');
	expect(await s.evaluate((e) => e.getAnimations({ subtree: true }).length)).toBe(0);
	await expect(s.locator('.sweep')).toBeHidden();
	await expect(s.locator('.pool')).toHaveCSS('opacity', '1');
});

test('with motion: the flood wipe, the breathing on the beat and the sweep every 4 beats, on their tokens', async ({
	page
}) => {
	await open(page, 'no-preference');
	// RoT §3.2.4: at most 4 layers move at once, the digit's crossfade included (it runs only on a change).
	expect(await part(page, 'cyan').evaluate((s) => s.getAnimations({ subtree: true }).length)).toBeLessThanOrEqual(4);
	const timing = await part(page, 'cyan').evaluate((s) =>
		Object.fromEntries(
			// What each layer declares, so a 600 ms flood that already ran still reads.
			['was', 'flood', 'pool', 'sweep'].map((c) => {
				const st = getComputedStyle(s.querySelector(`.${c}`)!);
				const n = st.animationIterationCount;
				return [
					c,
					{
						ms: parseFloat(st.animationDuration) * (st.animationDuration.endsWith('ms') ? 1 : 1000),
						iterations: n === 'infinite' ? Infinity : Number(n),
						direction: st.animationDirection
					}
				];
			})
		)
	);
	expect(timing).toEqual({
		was: { ms: 600, iterations: 1, direction: 'normal' },
		flood: { ms: 600, iterations: 1, direction: 'normal' },
		pool: { ms: 500, iterations: Infinity, direction: 'alternate' },
		sweep: { ms: 2000, iterations: Infinity, direction: 'normal' }
	});
});

test('every variant matches its shot at 960 × 540', async ({ page }) => {
	await open(page);
	for (const id of IDS)
		await expect(page.locator(`[data-part="${id}"]`)).toHaveScreenshot(`ng-tv-splash-${id}.png`, {
			animations: 'disabled'
		});
});
