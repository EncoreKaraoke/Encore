// ENC-NGTV-002 (next-gen tv.md §1, §4; T-02): Between, live on the new TV, at fixture moments. AT-TV-05: an empty
// line reads "Open mic" over "Who's next?" beside the QR. AT-TV-06: the next singer, Song · Artist, two more and
// "+ N more", and the hero, the name and the visual box keep their rects across phases and header states. Plus the
// base budgets and paint guards at every case.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { watchQuality } from '../../../parity/quality';
import { paintGuards, tvBudget, tvQuality, TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';
import { screenBudget } from '../../world/tv-budgets';
import { t } from '$lib/copy/en-tv';

// The fixture door (D-32) needs a build made with ENCORE_FIXTURES=1 (docs/E2E.md#behaviour-suites).
test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

type Rect = { l: number; t: number; w: number; h: number };
const rectOf = (page: Page, sel: string): Promise<Rect> =>
	page
		.locator(sel)
		.first()
		.evaluate((el) => {
			const r = el.getBoundingClientRect();
			return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
		});

async function open(browser: import('@playwright/test').Browser, baseURL: string, q: string) {
	const ctx = await browser.newContext({ baseURL, viewport: TV_VIEWPORT, deviceScaleFactor: 2 });
	const page = await ctx.newPage();
	await watchQuality(page);
	await page.addInitScript(soundOn);
	// `state=T-02`: the song on stage just ended, so every moment is between songs.
	await page.goto(`/tv?ui=next&${q}${q.includes('state=') ? '' : '&state=T-02'}`);
	await expect(page.locator('main.scene')).toHaveAttribute('data-screen', 'T-02');
	await expect(page.locator('[data-tv-between]')).toBeVisible();
	await page.evaluate(async () => {
		await document.fonts.ready;
		for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
	});
	return { ctx, page };
}

const CASES = [
	'at=jo',
	'at=jo&line=0',
	'at=jo&line=200',
	'at=jo&phase=warmup',
	'at=late',
	'at=crowd3',
	'at=crowd20&host=alex',
	'at=jo&names=long63'
];

for (const q of CASES)
	test(`T-02 ${q}: Between fits, base budgets and paint guards hold`, async ({ world, browser }, testInfo) => {
		const { ctx, page } = await open(browser, world.baseURL, q);
		try {
			expect(await tvQuality(page)).toEqual([]);
			// The song line never wraps and never leaves the hero: the artist gives way, then the title (tv.md §4).
			const meta = page.locator('[data-tv-between] [data-song-meta]');
			if (await meta.count()) {
				const fault = await meta.evaluate((e) => {
					const r = e.getBoundingClientRect();
					const hero = e.closest('[data-box="hero"]')!.getBoundingClientRect();
					if (r.height > parseFloat(getComputedStyle(e).lineHeight) * 1.5) return `two lines (${r.height} px)`;
					if (r.right > hero.right + 0.5) return `past the hero (${r.right} > ${hero.right})`;
					return '';
				});
				expect(fault, 'the song line').toBe('');
			}
			// The Then row stays in the hero, and "+ N more" is whole: two duets cut their chips' names instead.
			const then = page.locator('[data-tv-between] .then');
			if (await then.count()) {
				const fault = await then.evaluate((e) => {
					const hero = e.closest('[data-box="hero"]')!.getBoundingClientRect();
					for (const k of e.children) {
						const r = k.getBoundingClientRect();
						if (r.right > hero.right + 0.5) return `${k.className} past the hero (${r.right} > ${hero.right})`;
					}
					const more = e.querySelector('.more');
					if (more && more.scrollWidth > more.clientWidth + 0.5) return '"+ N more" cut';
					return '';
				});
				expect(fault, 'the Then row').toBe('');
			}
			expect(await tvBudget(page, screenBudget('T-02'))).toEqual([]);
			expect(await paintGuards(page)).toEqual([]);
			await page.screenshot({ path: testInfo.outputPath(`t02-${q.replace(/[&=]/g, '-')}.png`) });
		} finally {
			await ctx.close();
		}
	});

test('AT-TV-05: an empty line is "Open mic" in the header and "Who\'s next?" beside the QR', async ({
	world,
	browser
}) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=jo&line=0');
	try {
		await expect(page.locator('[data-tv-header]')).toHaveAttribute('data-word', 'openMic');
		await expect(page.locator('[data-tv-header] [data-slot="word"]')).toHaveText(t.tv.header.openMic);
		const between = page.locator('[data-tv-between]');
		await expect(between).toHaveAttribute('data-phase', 'empty');
		await expect(between.locator('[data-box="name"]')).toHaveText(t.tv.between.whosNext);
		await expect(between.locator('[data-song-meta]')).toHaveCount(0);
		await expect(between.locator('[data-box="vis"] svg.qr')).toBeVisible();
	} finally {
		await ctx.close();
	}
});

test('AT-TV-06: the next singer, Song · Artist, two more and "+ N more"', async ({ world, browser }) => {
	const { ctx, page } = await open(browser, world.baseURL, 'at=jo&line=200');
	try {
		await expect(page.locator('[data-tv-header]')).toHaveAttribute('data-word', 'upNext');
		const between = page.locator('[data-tv-between]');
		await expect(between).toHaveAttribute('data-phase', 'next');
		await expect(between.locator('[data-box="name"]')).not.toBeEmpty();
		await expect(between.locator('[data-song-meta] .ti')).not.toBeEmpty();
		await expect(between.locator('.then [role="listitem"]')).toHaveCount(2);
		await expect(between.locator('.then .more')).toHaveText(/^\+ \d+ more$/);
	} finally {
		await ctx.close();
	}
});

// The next singer's own state is theirs to show (tv.md §1 names the next singer): one picking another song (D-11)
// reads Picking in Song · Artist's place, and a song waiting for a maker (D-12) keeps its On hold after the title.
test('the next singer picking another song reads Picking; a held song reads On hold', async ({
	world,
	browser
}, testInfo) => {
	const picking = await open(browser, world.baseURL, 'at=jo&state=T-06/failed');
	try {
		await expect(picking.page.locator('[data-tv-between] [data-song-line]')).toHaveText(t.tv.line.picking);
		await expect(picking.page.locator('[data-tv-between] [data-song-meta]')).toHaveCount(0);
		await picking.page.screenshot({ path: testInfo.outputPath('t02-picking.png') });
	} finally {
		await picking.ctx.close();
	}
	const held = await open(browser, world.baseURL, 'at=packed&maker=off');
	try {
		const line = held.page.locator('[data-tv-between] [data-song-line]');
		await expect(line.locator('[data-held]')).toHaveText(t.tv.line.onHold);
		await expect(line.locator('.ti')).not.toBeEmpty();
		const fault = await line.evaluate((e) => {
			const hero = e.closest('[data-box="hero"]')!.getBoundingClientRect();
			const tag = e.querySelector('[data-held]')!.getBoundingClientRect();
			return tag.right > hero.right + 0.5 ? `On hold past the hero (${tag.right} > ${hero.right})` : '';
		});
		expect(fault).toBe('');
		expect(await tvQuality(held.page)).toEqual([]);
		await held.page.screenshot({ path: testInfo.outputPath('t02-held.png') });
	} finally {
		await held.ctx.close();
	}
});

test('AT-TV-06: the hero, the name and the visual box keep their rects across phases and header states', async ({
	world,
	browser
}) => {
	// Up next, a long line, warm-up, last call (a header state), Reconnecting (a header state; the stage dims).
	const moments = ['at=jo', 'at=jo&line=200', 'at=jo&phase=warmup', 'at=late', 'at=jo&offline=1'];
	const seen: Record<string, { hero: Rect; name: Rect; vis: Rect }> = {};
	for (const q of moments) {
		const { ctx, page } = await open(browser, world.baseURL, q);
		try {
			// The link is held down from the load; the TV counts it an outage after 3 s (T-16's wait), and Between stays.
			if (q.includes('offline')) {
				await expect(page.locator('[data-tv-header]')).toHaveAttribute('data-word', 'reconnecting', {
					timeout: 10_000
				});
				await expect(page.locator('main.scene')).toHaveAttribute('data-screen', 'T-02');
				await expect(page.locator('[data-tv-between]')).toHaveAttribute('data-dim', '');
			}
			const name = await rectOf(page, '[data-tv-between] [data-box="name"]');
			seen[q] = {
				hero: await rectOf(page, '[data-tv-between] [data-box="hero"]'),
				// The name's width is its text's; its top-left corner is what holds.
				name: { ...name, w: 0, h: 0 },
				vis: await rectOf(page, '[data-tv-between] [data-box="vis"]')
			};
		} finally {
			await ctx.close();
		}
	}
	const first = seen[moments[0]!]!;
	for (const q of moments) expect(seen[q], q).toEqual(first);
});
