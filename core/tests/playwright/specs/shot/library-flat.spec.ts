// Songs' Ready shelf (once /library; #1434, #1475), every state: a few songs, a long list, Sort & filter open, an
// empty library and Manage, at 390x844 and 320x568. The library is a FIXTURE (`/api/library` is answered here), so
// a long list and its artist and tag chips need no separations. `LIBRARY_SHOTS_OUT=<dir>` writes the PNGs, and per
// state the tab order with each stop's accessible name (`<state>-<width>.tabs.json`) and the layout shift seen.
//
// PINS THE LOOK, unless `LIBRARY_SHOTS_BEFORE=1` (a tree without the fix, which only records): every row is
// `SongRow flat` with Sing's 44 px cover square and no 16:9 frame (#1465), no text on the shelf is uppercase or
// letterspaced, nothing is ellipsised at 320, and no state shifts the layout.
import { test, expect } from '../../world/fixtures';
import type { Page } from '@playwright/test';
import type { Media } from '$lib/contract';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BEFORE = !!process.env.LIBRARY_SHOTS_BEFORE;
const SIZES = [
	{ width: 390, height: 844 },
	{ width: 320, height: 568 }
];

const ARTISTS = ['The Night Shift', 'Marisol Vega', 'Harbor Lights', 'Okonkwo & the Tide', 'Juniper'];
const TITLES = [
	'Neon Rain',
	'Back to the Bright Side of Town',
	'Paper Moons',
	'Hold On (Until the Morning Comes)',
	'Kitchen Floor Dancing',
	'Satellite Heart',
	'All the Way Home Tonight',
	'Velvet',
	'Summer in Reverse',
	'Gold Teeth, Silver Tongue'
];
function song(i: number): Media {
	return {
		id: `fx${String(i).padStart(2, '0')}`,
		source: 'youtube',
		sourceRef: `fx-${i}`,
		title: `${TITLES[i % TITLES.length]}${i >= TITLES.length ? ` ${Math.floor(i / TITLES.length) + 1}` : ''}`,
		artist: ARTISTS[i % ARTISTS.length],
		durationSec: 150 + ((i * 37) % 120),
		stemStatus: 'ready',
		lyricsStatus: 'ready',
		instrumentalRef: `derived/stems/fx${i}-instrumental.flac`
	} as Media;
}
const library = (n: number) => Array.from({ length: n }, (_, i) => song(i));
const tagsFor = (songs: Media[]) =>
	Object.fromEntries(songs.map((m, i) => [m.id, i % 3 === 0 ? ['duet'] : i % 3 === 1 ? ['80s'] : ['slow']]));

async function serve(page: Page, songs: Media[]): Promise<void> {
	await page.unroute('**/api/library');
	await page.route('**/api/library', (r) =>
		r.fulfill({ json: { library: songs, tags: tagsFor(songs), processing: [] } })
	);
}

/** The layout-shift total since the page loaded, every shift counted (a tap does not license a jump). */
const cls = (page: Page) => page.evaluate(() => (window as unknown as { __cls: number }).__cls ?? 0);
/** The same, counting only shifts no input had just asked for (what CLS itself counts). */
const unasked = (page: Page) => page.evaluate(() => (window as unknown as { __unasked: number }).__unasked ?? 0);

/** The page's tab stops in order, each with the name a screen reader would read. */
const tabs = (page: Page) =>
	page.evaluate(() => {
		const sel = 'a[href], button:not([disabled]), input:not([type=hidden]), select, textarea, [tabindex]';
		return [...document.querySelectorAll<HTMLElement>(sel)]
			.filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0 && !el.closest('[inert]'))
			.map((el) => {
				const by = el.getAttribute('aria-labelledby');
				const name =
					el.getAttribute('aria-label') ??
					(by
						? by
								.split(' ')
								.map((id) => document.getElementById(id)?.textContent ?? '')
								.join(' ')
						: null) ??
					el.textContent ??
					'';
				const pressed = el.getAttribute('aria-pressed') ?? el.getAttribute('aria-expanded');
				return `${el.tagName.toLowerCase()} "${name.replace(/\s+/g, ' ').trim()}"${pressed ? ` [${pressed}]` : ''}`;
			});
	});

/** Text in `main` dressed as an eyebrow, by computed style. */
const eyebrows = (page: Page) =>
	page.evaluate(() =>
		[...document.querySelectorAll('.shelf *')]
			.filter((el) => (el.textContent ?? '').trim() !== '')
			.filter((el) => {
				const s = getComputedStyle(el);
				return s.textTransform === 'uppercase' || parseFloat(s.letterSpacing) > 0.5;
			})
			.map((el) => `${el.tagName.toLowerCase()}: ${el.textContent!.trim().slice(0, 30)}`)
	);

/** Any row text cut by an ellipsis. */
const ellipsised = (page: Page) =>
	page.evaluate(() =>
		[...document.querySelectorAll<HTMLElement>('.shelf .row *')]
			.filter((el) => getComputedStyle(el).textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1)
			.map((el) => el.textContent!.trim().slice(0, 40))
	);

test('library: every state, before and after the flat rows', async ({ world }, testInfo) => {
	test.setTimeout(300_000);
	const out = process.env.LIBRARY_SHOTS_OUT ?? testInfo.outputDir;
	mkdirSync(out, { recursive: true });

	const ana = await world.openPhone('Ana');
	await ana.addInitScript(() => {
		const w = window as unknown as { __cls: number; __unasked: number };
		w.__cls = 0;
		w.__unasked = 0;
		new PerformanceObserver((list) => {
			for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) {
				w.__cls += e.value;
				if (!e.hadRecentInput) w.__unasked += e.value;
			}
		}).observe({ type: 'layout-shift', buffered: true });
	});

	async function shoot(name: string, vp: { width: number }, ready: () => Promise<void>): Promise<void> {
		await ready();
		await ana.evaluate(() => document.fonts.ready.then(() => true));
		await ana.waitForTimeout(300);
		const base = `${name}-${vp.width}`;
		const file = join(out, `${base}.png`);
		await ana.screenshot({ path: file, animations: 'disabled', caret: 'hide' });
		await testInfo.attach(`${base}.png`, { path: file, contentType: 'image/png' });
		// LOAD is every shift up to the rows showing; ACTION is what the state's own tap or keystroke moved after it
		// (a filter that drops rows, a panel that opens above them), recorded for the main-vs-head comparison.
		// UNASKED is the part of ACTION no input had just asked for: what CLS counts, and what must stay 0.
		const total = await cls(ana);
		const quiet = await unasked(ana);
		const shift = { load: loaded, action: total - since, unasked: quiet - sinceUnasked };
		since = total;
		sinceUnasked = quiet;
		writeFileSync(join(out, `${base}.tabs.json`), JSON.stringify({ cls: shift, tabs: await tabs(ana) }, null, 1));
		console.log(`CLS ${base}: load ${shift.load}, action ${shift.action}, unasked ${shift.unasked}`);
		if (BEFORE) {
			console.log(`BEFORE ${base}: eyebrows ${JSON.stringify(await eyebrows(ana))}`);
			return;
		}
		expect(shift.load, `${base}: layout shift while loading`).toBe(0);
		expect(shift.unasked, `${base}: a shift nobody asked for`).toBe(0);
		expect(await eyebrows(ana), `${base}: no eyebrow`).toEqual([]);
		expect(await ellipsised(ana), `${base}: nothing ellipsised`).toEqual([]);
		const rows = ana.locator('.shelf .row');
		if ((await rows.count()) > 0 && !name.startsWith('manage')) {
			expect(await ana.locator('.shelf .row:not(.flat)').count(), `${base}: every row flat`).toBe(0);
			// Sing's cover square, never the card's 16:9 frame (#1465).
			expect(await ana.locator('.shelf .row .thumb').count(), `${base}: no 16:9 frame`).toBe(0);
			const box = await rows.first().locator('.cover').boundingBox();
			expect(box && [box.width, box.height], `${base}: the 44 px cover square`).toEqual([44, 44]);
		}
	}

	/** The shift total when the page's rows first showed, and when the previous state was shot. */
	let loaded = 0;
	let since = 0;
	let sinceUnasked = 0;
	const open = async (n: number) => {
		await serve(ana, library(n));
		await ana.goto('/');
		await (n ? rowsShown() : expect(ana.getByRole('heading', { name: 'No karaoke tracks yet' })).toBeVisible());
		await ana.evaluate(() => document.fonts.ready.then(() => true));
		await ana.waitForTimeout(300);
		loaded = since = await cls(ana);
		sinceUnasked = await unasked(ana);
	};
	const rowsShown = () => expect(ana.locator('.shelf .row').first()).toBeVisible();

	for (const vp of SIZES) {
		await ana.setViewportSize({ ...vp });
		await open(3);
		await shoot('few', vp, rowsShown);
		await open(40);
		await shoot('long', vp, rowsShown);
		await ana.getByRole('button', { name: /^Sort & filter/ }).click();
		await shoot('sort', vp, () => expect(ana.locator('#library-refine')).toBeVisible());
		await open(0);
		await shoot('empty', vp, () => expect(ana.getByRole('heading', { name: 'No karaoke tracks yet' })).toBeVisible());
	}

	await world.becomeHost(ana);
	for (const vp of SIZES) {
		await ana.setViewportSize({ ...vp });
		await open(40);
		await rowsShown();
		await ana.getByTestId('manage-toggle').click();
		await shoot('manage', vp, () => expect(ana.getByTestId('pick-all')).toBeVisible());
	}
});

// #1639: at 200% text the art and the Add key sit at the title's top, beside the song they belong to.
test('library: at 200% text a row keeps its art and Add key beside the title', async ({ world }) => {
	const ana = await world.openPhone('Ana');
	await serve(ana, library(4));
	for (const width of [390, 320]) {
		await ana.setViewportSize({ width, height: 844 });
		await ana.goto('/');
		await ana.addStyleTag({ content: 'html { font-size: 200% !important; }' });
		await expect(ana.locator('.shelf .row').first()).toBeVisible();
		const gaps = await ana
			.locator('.shelf .row')
			.first()
			.evaluate((row) => {
				const top = (sel: string) => row.querySelector(sel)!.getBoundingClientRect().top;
				const title = top('.t');
				return {
					art: Math.round(top('[data-slot=item-media]') - title),
					add: Math.round(top('[data-slot=button]') - title)
				};
			});
		expect(gaps.art, `px the art sits below the title at ${width}`).toBeLessThanOrEqual(8);
		expect(gaps.add, `px the Add key sits below the title at ${width}`).toBeLessThanOrEqual(8);
	}
});
