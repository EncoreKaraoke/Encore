// #5737: the TV lyric shape corpus (world/lyric-shapes.ts) on T-04's stage, at two TV sizes and two text sizes. Each
// shape is put on every line of the fixture turn's lyrics on their way to the TV, and the drawn rows are read in the
// page (their boxes, never pixels) for the shape bugs the owner found: a row that wraps (#5641), a unit wider than a
// row (#5655), a cue's own line break (#5656), "No lyrics" for a line-timed song (#5514), and the reading line.
import type { Browser, Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { openTvRoom } from '../../world/tv-room';
import { LYRIC_SHAPES, shapeDoc, type LyricShape } from '../../world/lyric-shapes';
import type { LyricDoc } from '$lib/contract';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const STAGE = 'main.scene[data-screen="T-04"]';
const SIZES = [
	{ width: 1280, height: 720 },
	{ width: 1920, height: 1080 }
];
type View = (typeof SIZES)[number];
const SCALES = [1, 1.3];

/** Theo's paused stage, so the rows hold still, with `shape` on every line, the root at `scale` from the first frame:
 *  the rows split for the root size the TV has when the doc comes (T04Stage's `fontScale`). */
async function open(browser: Browser, baseURL: string, viewport: View, scale: number, shape: LyricShape) {
	// As `setTvScale`: Android's font scale is a larger root (TVS-35), here before the page's first layout.
	const root = `calc(min(100vw / 60, 100vh / 33.75) * ${scale})`;
	const init = `document.documentElement.style.setProperty('font-size', '${root}', 'important')`;
	const tv = await openTvRoom(browser, baseURL, { at: 'theo', state: 'T-04/paused', viewport, init });
	await tv.ctx.route('**/api/tv/turns/*/lyrics', async (route) => {
		const doc = (await (await route.fetch()).json()) as LyricDoc;
		await route.fulfill({ json: shapeDoc(doc, shape) });
	});
	// The room holds the fixture now (openTvRoom), so the reload's first snapshot is the paused stage again.
	await tv.page.reload();
	// Settled: the current line holds the shape's words in the loaded face, with nothing but the held wipes still
	// moving (the stack's fit has run). A stage that never gets there is read as it is, so its break is named.
	await tv.page
		.waitForFunction(
			({ sel, want }) => {
				const rows = [...document.querySelectorAll(`${sel} .ly[data-role="cur"] .text > .row .ly-base`)];
				const drawn = rows.map((r) => r.textContent).join('');
				if (drawn.replace(/\s/g, '') !== want || document.fonts.status !== 'loaded') return false;
				return document.getAnimations().every((a) => {
					const el = (a.effect as KeyframeEffect | null)?.target as Element | null;
					return a.playState !== 'running' || !el?.closest('.ly') || !!el.closest('.ly-wipe, .sub-row');
				});
			},
			{ sel: STAGE, want: shape.text.replace(/\s/g, '') },
			{ polling: 'raf', timeout: 10_000 }
		)
		.catch(() => {});
	return tv;
}

/** #5737's five invariants, read from the drawn rows; each break, named. */
const broken = (page: Page, shape: LyricShape) =>
	page.evaluate(
		({ sel, text, reading }) => {
			const out: string[] = [];
			if (document.querySelector(`${sel} .none-line`)) return ['a song with lines shows "No lyrics"'];
			/** How many lines an element's text is laid out on: its boxes, grouped where they overlap vertically (a
			 *  fallback face's run sits a little higher or lower on the same line). */
			const lines = (el: Element) => {
				const range = document.createRange();
				range.selectNodeContents(el);
				const boxes = [...range.getClientRects()].filter((r) => r.width > 0).sort((a, b) => a.top - b.top);
				let n = 0;
				let bottom = -Infinity;
				for (const r of boxes)
					if (r.top >= bottom - 2) {
						n++;
						bottom = r.bottom;
					} else bottom = Math.max(bottom, r.bottom);
				return n;
			};
			const shown = [...document.querySelectorAll<HTMLElement>(`${sel} .ly:not(.instrumental)`)].filter(
				(e) => getComputedStyle(e).display !== 'none'
			);
			for (const ly of shown)
				[...ly.querySelectorAll('.text > .row')].forEach((row, i) => {
					const name = `${ly.dataset.role} row ${i + 1} "${row.querySelector('.ly-base')?.textContent}"`;
					// 1. No row wraps: each row is one line box tall.
					const n = lines(row.querySelector('.ly-base')!);
					if (n !== 1) out.push(`${name} wraps onto ${n} lines`);
					// 2. Each row has exactly one wipe, and its sung copy is drawn on that one line too.
					const wipes = row.querySelectorAll('.ly-wipe');
					if (wipes.length !== 1) out.push(`${name} has ${wipes.length} wipes`);
					const fill = wipes[0]?.querySelector('.ly-fill');
					if (fill && lines(fill) !== 1) out.push(`${name}'s wipe is drawn on ${lines(fill)} lines`);
				});
			const cur = document.querySelector(`${sel} .ly[data-role="cur"]`);
			if (!cur) return [...out, 'the stage shows no current line'];
			const rows = [...cur.querySelectorAll('.text > .row')].map((r) => {
				const box = r.getBoundingClientRect();
				const wipe = r.querySelector('.ly-wipe')!.getBoundingClientRect();
				return { text: r.querySelector('.ly-base')!.textContent!, sung: (wipe.right - box.left) / box.width };
			});
			// One wipe at a time: a line's rows are sung in turn, never two part-sung at once.
			const partSung = rows.filter((r) => r.sung > 0.02 && r.sung < 0.98).length;
			if (partSung > 1) out.push(`${partSung} rows of the current line are part-sung at once`);
			// 3. A cue's `\n` starts a new row: each of its lines ends where a row does, and no words are lost.
			const bare = (s: string) => s.replace(/\s/g, '');
			let sum = 0;
			const ends = new Set(rows.map((r) => (sum += bare(r.text).length)));
			const cue = text.split('\n').filter((s) => s.trim());
			for (let i = 0; i < cue.length - 1; i++)
				if (!ends.has(bare(cue.slice(0, i + 1).join('')).length)) out.push(`cue line ${i + 1} doesn't end a row`);
			if (bare(rows.map((r) => r.text).join('')) !== bare(text)) out.push('the rows lose words of the line');
			// 5. A romanized song draws its reading line.
			// (A reading that fills with the words is drawn twice, its base and its wipe's copy.)
			const sub = cur.querySelector('.sub');
			const said = sub?.querySelector('.ly-base') ?? sub;
			if (reading && (!sub || getComputedStyle(sub).display === 'none' || said?.textContent !== reading))
				out.push('the current line draws no reading');
			return out;
		},
		{ sel: STAGE, text: shape.text, reading: shape.reading ?? null }
	);

for (const view of SIZES)
	for (const scale of SCALES)
		for (const shape of LYRIC_SHAPES)
			test(`${shape.name} at ${view.width}×${view.height} ×${scale}`, async ({ browser, world }) => {
				const tv = await open(browser, world.baseURL, view, scale, shape);
				try {
					expect(await broken(tv.page, shape)).toEqual([]);
				} finally {
					await tv.close();
				}
			});
