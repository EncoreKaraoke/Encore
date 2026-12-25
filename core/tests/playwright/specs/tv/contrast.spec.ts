// 04 §9 Contrast (TV-77, DL-BLD-171): every visible text node is at least 4.5 : 1 against what it is drawn on, on
// every T- state in the fixtures (the parity pair list's app URLs). Each node's box is shot at 960 × 540, DPR 2, with
// all text hidden; its contrast is the 10th percentile of its computed colour against those pixels (the 10 % worst
// background under it). The worst node per state is an annotation, and a node under the floor fails (DL-BLD-174).
import type { Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { test, expect } from '../../world/fixtures';
import { SCREEN_IDS } from '../../../parity/pairs';
import { tvStatePage, tvStates } from '../../world/tv-words';

// The fixture door (D-32) needs a build made with ENCORE_FIXTURES=1 (docs/E2E.md#behaviour-suites).
test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const FLOOR = 4.5;
const DPR = 2;
/** States with no parity pair that a spec's AT still checks here (T-04 AT-21's line-timed frames, TV-79). */
const UNPAIRED: Record<string, string[]> = {
	'T-04': ['/tv?ui=next&at=theo&state=T-04/line-timed', '/tv?ui=next&at=theo&state=T-04/line-timed-cjk']
};

interface Target {
	text: string;
	rgba: [number, number, number, number];
	box: { x: number; y: number; w: number; h: number };
}

/** Each visible element with its own text, its computed colour and its box. */
function targets(page: Page): Promise<Target[]> {
	return page.evaluate(() => {
		const out: Target[] = [];
		const root = document.querySelector('[data-tv-root]') ?? document.body;
		for (const el of root.querySelectorAll('*')) {
			const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent!.trim());
			if (!own.length) continue;
			if (!el.checkVisibility({ visibilityProperty: true })) continue;
			// A look painted ahead at 0 opacity (BottomBand's) is not seen; its words are measured when it shows.
			let op = 1;
			for (let e: Element | null = el; e; e = e.parentElement) op *= parseFloat(getComputedStyle(e).opacity);
			if (op < 0.01) continue;
			// A 1 px clipped box is screen-reader-only (TvBubbles' names); its text's own range is still full size.
			const box = el.getBoundingClientRect();
			if (box.width <= 1 || box.height <= 1) continue;
			const range = document.createRange();
			range.setStartBefore(own[0]!);
			range.setEndAfter(own.at(-1)!);
			const r = range.getBoundingClientRect();
			if (r.width <= 1 || r.height <= 1 || r.right <= 0 || r.bottom <= 0) continue;
			if (r.left >= innerWidth || r.top >= innerHeight) continue;
			const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(getComputedStyle(el).color);
			if (!m) continue;
			out.push({
				text: (el.textContent ?? '').trim().slice(0, 40),
				rgba: [+m[1]!, +m[2]!, +m[3]!, m[4] === undefined ? 1 : +m[4]],
				box: {
					x: Math.max(0, r.left),
					y: Math.max(0, r.top),
					w: Math.min(innerWidth, r.right) - Math.max(0, r.left),
					h: Math.min(innerHeight, r.bottom) - Math.max(0, r.top)
				}
			});
		}
		return out;
	});
}

/** Waits until no text node changes its words, colour or box for `STILL_MS`, from 800 ms after the scene shows (its
 *  fade-in) and at most `SETTLE_MAX_MS`: a header or band that swaps its text after load (Get ready, Catching up,
 *  #6224) is measured once it holds, not between the read and the shot. Past the cap it measures as it is. */
const STILL_MS = 600;
const SETTLE_MAX_MS = 5_000;
async function settle(page: Page): Promise<void> {
	await page.waitForTimeout(800);
	const sig = async () => JSON.stringify(await targets(page));
	const end = Date.now() + SETTLE_MAX_MS;
	let last = await sig();
	let since = Date.now();
	while (Date.now() - since < STILL_MS && Date.now() < end) {
		await page.waitForTimeout(150);
		const now = await sig();
		if (now !== last) {
			last = now;
			since = Date.now();
		}
	}
}

const lin = (c: number) => {
	const s = c / 255;
	return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const lum = (r: number, g: number, b: number) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);

/** The 10th-percentile contrast of `t`'s colour (composited over each pixel when translucent) against its box. */
function contrastOf(png: PNG, t: Target): number {
	const [fr, fg, fb, fa] = t.rgba;
	const ratios: number[] = [];
	const x1 = Math.min(png.width, Math.round((t.box.x + t.box.w) * DPR));
	const y1 = Math.min(png.height, Math.round((t.box.y + t.box.h) * DPR));
	for (let y = Math.round(t.box.y * DPR); y < y1; y++)
		for (let x = Math.round(t.box.x * DPR); x < x1; x++) {
			const i = (y * png.width + x) * 4;
			const [br, bg, bb] = [png.data[i]!, png.data[i + 1]!, png.data[i + 2]!];
			const l1 = lum(fr * fa + br * (1 - fa), fg * fa + bg * (1 - fa), fb * fa + bb * (1 - fa));
			const l2 = lum(br, bg, bb);
			ratios.push((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05));
		}
	ratios.sort((a, b) => a - b);
	return ratios[Math.floor(ratios.length * 0.1)] ?? 21;
}

/** Every text node on the page under `FLOOR`, worst first, and the worst one. */
async function measure(page: Page): Promise<{ under: string[]; worst: string }> {
	const list = await targets(page);
	const hide = await page.addStyleTag({
		content:
			'[data-tv-root] *, [data-tv-root] *::before, [data-tv-root] *::after { color: transparent !important; ' +
			'-webkit-text-fill-color: transparent !important; -webkit-text-stroke-color: transparent !important; ' +
			'text-shadow: none !important; text-decoration-color: transparent !important }'
	});
	await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
	const png = PNG.sync.read(await page.screenshot({ animations: 'disabled' }));
	await hide.evaluate((el) => (el as Element).remove());
	const graded = list
		.map((t) => ({ t, ratio: contrastOf(png, t) }))
		.sort((a, b) => a.ratio - b.ratio)
		.map(({ t, ratio }) => ({ line: `"${t.text}" ${ratio.toFixed(2)} : 1 (rgba ${t.rgba.join(',')})`, ratio }));
	return {
		under: graded.filter((g) => g.ratio < FLOOR).map((g) => g.line),
		worst: graded[0]?.line ?? 'no text'
	};
}

for (const id of SCREEN_IDS.filter((s) => s.startsWith('T-')))
	test(`${id}: every text node is ${FLOOR} : 1 or more on every state`, async ({ world, browser }) => {
		const urls = [...tvStates(id), ...(UNPAIRED[id] ?? [])];
		test.skip(urls.length === 0, `${id} has no parity pair`);
		test.setTimeout(30_000 + urls.length * 10_000);
		const { ctx, page } = await tvStatePage(browser, world.baseURL, DPR);
		const failing: string[] = [];
		try {
			for (const url of urls) {
				await page.goto(url);
				await expect(page.locator('main.scene')).toBeVisible();
				// The scene's own fade-in, then every text node holding still, before the shot (#6224).
				await settle(page);
				const { under, worst } = await measure(page);
				const note = under.length ? `under ${FLOOR} : 1: ${under.join('; ')}` : `worst ${worst}`;
				test.info().annotations.push({ type: url, description: note });
				expect(worst, `${url} has text`).not.toBe('no text');
				if (under.length) failing.push(`${url}: ${under.join('; ')}`);
			}
		} finally {
			await ctx.close();
		}
		// Every state is read first, so one run lists them all.
		expect(failing, `text under ${FLOOR} : 1`).toEqual([]);
	});
