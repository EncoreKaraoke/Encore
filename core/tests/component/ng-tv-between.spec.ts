// ENC-NGTV-002 on the gallery (next-gen tv.md §4 Between, §7): the Between stage. AT-TV-05: an empty line reads
// "Who's next?" beside the QR. AT-TV-06: the next singer, Song · Artist, 2 more and "+ N more", and the hero, the
// name's top-left corner and the visual box keep their rects in every phase and header state, at 1920, 3840 and 1280.
// A screenshot per variant fails on drift.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { frameQuery } from '$lib/gallery/enc/registry';
import { t } from '$lib/copy/en-tv';

test.describe.configure({ mode: 'default' });

const SECTION = 'NG-TV-between';
const IDS = ['empty', 'next', 'duet', 'long', 'offline', 'couldnt-play'];
const LAST = `[data-part="couldnt-play"] [data-tv-between]`;
// The TV's own root size (TvApp, 04 TV-02), so 1rem is 16 px at 960 × 540 and scales with the set.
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

async function open(page: Page, width = 960, height = 540): Promise<void> {
	await page.setViewportSize({ width, height });
	const q = frameQuery({ frame: 'tv', phase: 'peak', reduceMotion: true, section: SECTION });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}`, { waitUntil: 'networkidle' });
	await page.addStyleTag({ content: TV_ROOT });
	await page.locator(LAST).waitFor();
}

const part = (page: Page, id: string) => page.locator(`[data-part="${id}"] [data-tv-between]`);

/** The hero's and the visual box's rects and the name's top-left corner, relative to the stage. */
async function boxesOf(page: Page, id: string) {
	return part(page, id).evaluate((s) => {
		const o = s.getBoundingClientRect();
		const r = (sel: string) => s.querySelector(`[data-box="${sel}"]`)!.getBoundingClientRect();
		const round = (v: number) => Math.round(v * 10) / 10;
		const [hero, vis, name] = [r('hero'), r('vis'), r('name')];
		return {
			hero: [hero.left - o.left, hero.top - o.top, hero.width, hero.height].map(round),
			vis: [vis.left - o.left, vis.top - o.top, vis.width, vis.height].map(round),
			name: [name.left - o.left, name.top - o.top].map(round)
		};
	});
}

for (const [w, h] of [
	[1920, 1080],
	[3840, 2160],
	[1280, 720]
])
	test(`AT-TV-06: the hero, the name and the visual box keep their rects in every phase and state at ${w}`, async ({
		page
	}) => {
		await open(page, w, h);
		const first = await boxesOf(page, IDS[0]);
		for (const id of IDS.slice(1)) expect(await boxesOf(page, id), id).toEqual(first);
	});

test('AT-TV-05: an empty line reads "Who\'s next?" beside the QR', async ({ page }) => {
	await open(page);
	const s = part(page, 'empty');
	await expect(s).toHaveAttribute('data-phase', 'empty');
	await expect(s.locator('[data-box="name"]')).toHaveText(t.tv.between.whosNext);
	await expect(s.locator('[data-box="vis"] svg').first()).toBeVisible();
	await expect(s.locator('[data-song-meta]')).toHaveCount(0);
});

test('AT-TV-06: the next singer, Song · Artist, the two after and "+ N more"', async ({ page }) => {
	await open(page);
	const s = part(page, 'next');
	await expect(s.locator('[data-box="name"]')).toHaveText('Sam');
	await expect(s.locator('[data-song-meta] .ti')).toHaveText('Africa');
	await expect(s.locator('[data-song-meta] .ar')).toHaveText('Toto');
	const then = s.getByRole('list', { name: t.tv.t03.then });
	await expect(then.getByRole('listitem')).toHaveText([/^2\s*P\s*Priya\s*$/, /^3\s*J\s*Jo\s*$/]);
	await expect(then).toContainText(t.tv.t02.more(9));
	await expect(part(page, 'duet').locator('[data-box="name"]')).toHaveText(t.tv.t03.who('Bo', 'Kai'));
	await expect(part(page, 'long').getByRole('list')).not.toContainText('more');
});

test('Reconnecting: the QR waits at opacity.away and the name goes out to secondary ink', async ({ page }) => {
	await open(page);
	const look = (id: string) =>
		part(page, id).evaluate((s) => {
			const word = getComputedStyle(s.querySelector('[data-box="name"] .word')!);
			const probe = document.createElement('span');
			probe.style.color = 'var(--enc-color-text-secondary)';
			s.append(probe);
			const secondary = getComputedStyle(probe).color;
			probe.remove();
			return {
				vis: Number(getComputedStyle(s.querySelector('[data-box="vis"]')!).opacity),
				hero: Number(getComputedStyle(s.querySelector('[data-box="hero"]')!).opacity),
				out: word.color === secondary && word.textShadow === 'none'
			};
		});
	const off = await look('offline');
	expect(off.vis).toBeLessThan(1);
	expect(off).toMatchObject({ hero: 1, out: true });
	expect(await look('next')).toEqual({ vis: 1, hero: 1, out: false });
});

test('a long artist gives way first; the title holds', async ({ page }) => {
	await open(page);
	// Each box against the same text laid out free beside it, so an ellipsis can't hide inside a rounded scrollWidth.
	const cut = await part(page, 'long')
		.locator('[data-song-meta]')
		.evaluate((e) => {
			const short = (el: HTMLElement) => {
				const free = el.cloneNode(true) as HTMLElement;
				free.style.cssText = 'position:absolute;visibility:hidden;max-inline-size:none;inline-size:auto';
				e.append(free);
				const lost = free.getBoundingClientRect().width - el.getBoundingClientRect().width;
				free.remove();
				return lost > 0.5;
			};
			return {
				title: short(e.querySelector<HTMLElement>('.ti')!),
				artist: short(e.querySelector<HTMLElement>('.ar')!)
			};
		});
	expect(cut).toEqual({ title: false, artist: true });
});

test('every variant matches its shot at 960 × 540', async ({ page }) => {
	await open(page);
	for (const id of IDS)
		await expect(page.locator(`[data-part="${id}"]`)).toHaveScreenshot(`ng-tv-between-${id}.png`, {
			animations: 'disabled'
		});
});
