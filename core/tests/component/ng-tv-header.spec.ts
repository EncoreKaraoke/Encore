// ENC-NGTV-001 on the gallery (next-gen tv.md §4, §7): the one TV header. AT-TV-01: its left slot, cheers column,
// anchor and word keep one rect in every moment and header state, at 1920, 3840 and 1280 (rem scales with the TV's
// root, 04 TV-02). AT-TV-02/03: the state words and the dim. A screenshot per moment fails on drift.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { frameQuery } from '$lib/gallery/enc/registry';
import { t } from '$lib/copy/en-tv';

test.describe.configure({ mode: 'default' });

const SECTION = 'NG-TV-header';
const IDS = [
	'open-mic',
	'up-next',
	'nice-one',
	'singing',
	'get-ready',
	'duet',
	'last-call',
	'offline',
	'couldnt-play',
	'paused'
];
const SLOTS = ['left', 'word', 'cheers', 'anchor'];
// The TV's own root size (TvApp, 04 TV-02), so 1rem is 16 px at 960 × 540 and scales with the set.
const TV_ROOT = 'html { font-size: min(calc(100vw / 60), calc(100vh / 33.75)) !important; }';

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(
		await context.newPage(),
		`/components/enc/frame?frame=tv&section=${SECTION}`,
		'[data-part="paused"] [data-tv-header]'
	);
	await context.close();
});
test.afterAll(async () => gallery?.stop());

async function open(page: Page, width = 960, height = 540): Promise<void> {
	await page.setViewportSize({ width, height });
	const q = frameQuery({ frame: 'tv', phase: 'peak', reduceMotion: true, section: SECTION });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.addStyleTag({ content: TV_ROOT });
	await page.locator('[data-part="paused"] [data-tv-header]').waitFor();
}

/** Each slot's box relative to its header: left, top, height (the slot widths may differ only in the left one). */
async function slotsOf(page: Page, id: string) {
	return page.locator(`[data-part="${id}"] [data-tv-header]`).evaluate((h, slots) => {
		const o = h.getBoundingClientRect();
		const out: Record<string, number[]> = { header: [o.width, o.height] };
		for (const s of slots) {
			const r = h.querySelector(`[data-slot="${s}"]`)!.getBoundingClientRect();
			out[s] = [r.left - o.left, r.top - o.top, r.height].map((v) => Math.round(v * 10) / 10);
		}
		return out;
	}, SLOTS);
}

for (const [w, h] of [
	[1920, 1080],
	[3840, 2160],
	[1280, 720]
])
	test(`AT-TV-01: every slot keeps one rect in every moment and state at ${w}`, async ({ page }) => {
		await open(page, w, h);
		const first = await slotsOf(page, IDS[0]);
		for (const id of IDS.slice(1)) expect(await slotsOf(page, id), id).toEqual(first);
	});

test('the anchor reads the room: code, count, and one label', async ({ page }) => {
	await open(page);
	const anchor = page.locator('[data-part="up-next"] [data-slot="anchor"]');
	// One spoken line (hidden text: a bare div may not carry aria-label); the drawn parts are aria-hidden.
	await expect(anchor.locator('.vh')).toHaveText(t.tv.header.join('PINE 42', 14));
	expect(await anchor.evaluate((e) => [...e.children].filter((c) => !c.matches('.vh, [aria-hidden]')).length)).toBe(0);
	await expect(anchor).toContainText('PINE 42');
	await expect(anchor).toContainText('14 here');
});

test('AT-TV-02: Reconnecting in warn, the retry, and the anchor dims', async ({ page }) => {
	await open(page);
	const h = page.locator('[data-part="offline"] [data-tv-header]');
	await expect(h.locator('[data-slot="word"]')).toHaveText(t.tv.header.reconnecting);
	await expect(h.locator('[data-slot="left"]')).toContainText(t.tv.header.retry(8));
	// The mark fades; the words step down to secondary ink and keep full opacity, so they keep contrast (QA-08).
	const a = h.locator('[data-slot="anchor"]');
	const look = await a.evaluate((e) => {
		const s = (q: string) => getComputedStyle(e.querySelector(q) as Element);
		return {
			anchor: Number(getComputedStyle(e).opacity),
			mark: Number(s('.qm').opacity),
			code: s('.code').color,
			cnt: s('.cnt').color
		};
	});
	expect(look.mark).toBeLessThan(1);
	expect(look.anchor).toBe(1);
	expect(look.code).toBe(look.cnt);
	const live = await page
		.locator('[data-part="last-call"] [data-slot="anchor"] .code')
		.evaluate((e) => getComputedStyle(e).color);
	expect(look.code).not.toBe(live);
});

test("AT-TV-03, AT-TV-04: Last call and Couldn't play take only the left slot", async ({ page }) => {
	await open(page);
	await expect(page.locator('[data-part="last-call"] [data-slot="left"]')).toHaveText(
		new RegExp(`^\\s*${t.tv.header.lastCall}\\s*${t.tv.header.left(3)}\\s*$`)
	);
	await expect(page.locator('[data-part="couldnt-play"] [data-slot="left"]')).toContainText(t.tv.header.songOf('Sam'));
	for (const id of ['last-call', 'couldnt-play'])
		await expect(page.locator(`[data-part="${id}"] [data-slot="anchor"]`)).toHaveCSS('opacity', '1');
});

test('a long artist gives way first; the title holds', async ({ page }) => {
	await open(page);
	const sa = page.locator('[data-part="duet"] [data-song-meta]');
	// Each box against the same text laid out free beside it, so an ellipsis can't hide inside a rounded scrollWidth.
	const cut = await sa.evaluate((e) => {
		const short = (el: HTMLElement) => {
			const free = el.cloneNode(true) as HTMLElement;
			free.style.cssText = 'position:absolute;visibility:hidden;max-inline-size:none;inline-size:auto';
			e.append(free);
			const lost = free.getBoundingClientRect().width - el.getBoundingClientRect().width;
			free.remove();
			return lost > 0.5;
		};
		return { title: short(e.querySelector<HTMLElement>('.ti')!), artist: short(e.querySelector<HTMLElement>('.ar')!) };
	});
	expect(cut).toEqual({ title: false, artist: true });
});

test("#6142: a notice's long name is cut to the glyph, and the sentence follows it with no gap", async ({ page }) => {
	for (const [w, h] of [
		[960, 540],
		[1920, 1080]
	] as const) {
		await open(page, w, h);
		const obj = page.locator('[data-part="notice-long"] [data-tv-notice] .obj');
		await expect(obj).toHaveText(/^Barth.*…$/);
		const fit = await obj.evaluate((el) => {
			// The box against its own text laid out free, and the next part's start against the box's end.
			const free = el.cloneNode(true) as HTMLElement;
			free.style.cssText = 'position:absolute;visibility:hidden;max-inline-size:none;inline-size:auto';
			el.parentElement!.append(free);
			const r = el.getBoundingClientRect();
			const natural = free.getBoundingClientRect().width;
			free.remove();
			const next = (el.nextElementSibling as HTMLElement).getBoundingClientRect();
			// `+ 0` so a -0 reads as 0.
			return { hidden: Math.round(natural - r.width) + 0, gap: Math.round(next.left - r.right) + 0 };
		});
		expect(fit, `${w}`).toEqual({ hidden: 0, gap: 0 });
		await expect(page.locator('[data-part="notice-long"] [data-tv-notice]')).toContainText("'s song out");
	}
});

test('every moment matches its shot at 960 × 540', async ({ page }) => {
	await open(page);
	for (const id of IDS)
		await expect(page.locator(`[data-part="${id}"]`)).toHaveScreenshot(`ng-tv-header-${id}.png`, {
			animations: 'disabled'
		});
});
