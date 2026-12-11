// #5492 in a real browser: the reading under the lit line fills with its words, on the same clock and in the same
// colour, as the lit line's second wipe pair (T-04 §8, DL-BLD-200). C11's `live-reading` case at 960 x 540, its clock
// driven as `window.encReadingClock`; the song is `READING_DOC`.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { frameQuery } from '$lib/gallery/enc/registry';

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	const q = 'frame=tv&section=C11&case=live-reading';
	await gallery.open(await context.newPage(), `/components/enc/frame?${q}`, '[data-case="live-reading"]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());

const CASE = '[data-case="live-reading"]';
const cur = (page: Page) => page.locator(`${CASE} .ly[data-role="cur"]`);

async function open(page: Page): Promise<void> {
	await page.setViewportSize({ width: 960, height: 540 });
	const q = frameQuery({ frame: 'tv', text: 100, phase: 'peak', reduceMotion: true, section: 'C11' });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}&case=live-reading`, { waitUntil: 'networkidle' });
	await page.waitForFunction(() => 'encReadingClock' in window);
}

/** The clock stopped at `s`, once the engine's next check (10 fps) has placed the pairs there. */
async function at(page: Page, s: number): Promise<void> {
	await page.evaluate((s) => {
		const c = (window as never as { encReadingClock: { seek(s: number): void; pause(): void } }).encReadingClock;
		c.seek(s);
		c.pause();
	}, s);
	await page.waitForTimeout(250);
}

/** How far through its words each wipe of the lit line is: word i at its left edge reads i, at its right edge i + 1.
 *  `words` and `reading` are each word's `[from, to)` in the row's text and in the reading's. */
const progress = (page: Page, words: [number, number][], reading: [number, number][]) =>
	page.evaluate(
		({ words, reading, sel }) => {
			const of = (row: Element, spans: [number, number][]) => {
				const text = row.querySelector('.ly-base')!.firstChild as Text;
				const box = text.parentElement!.getBoundingClientRect();
				const wipe = row.querySelector<HTMLElement>('.ly-wipe')!;
				const covered = box.width + new DOMMatrix(getComputedStyle(wipe).transform).m41;
				const range = document.createRange();
				let p = 0;
				spans.forEach(([a, b], i) => {
					range.setStart(text, a);
					range.setEnd(text, b);
					const r = range.getBoundingClientRect();
					const [left, right] = [r.left - box.left, r.right - box.left];
					if (covered >= right - 0.5) p = i + 1;
					else if (covered > left) p = i + (covered - left) / (right - left);
				});
				return p;
			};
			const ly = document.querySelector(`${sel} .ly[data-role="cur"]`)!;
			return { words: of(ly.querySelector('.row')!, words), reading: of(ly.querySelector('.sub-row')!, reading) };
		},
		{ words, reading, sel: CASE }
	);

test('#5492: the reading fills word for word with the line, at every sampled time (worker slices and the TV own)', async ({
	page
}) => {
	await open(page);
	// Line 1, 我的情不移 under "wǒ de qíng bù yí" (the worker's slices): one character a word, 0.6 s apart from 1 s.
	const one: [number, number][] = [0, 1, 2, 3, 4].map((i) => [i, i + 1]);
	const oneReading: [number, number][] = [
		[0, 2],
		[3, 5],
		[6, 10],
		[11, 13],
		[14, 16]
	];
	// Line 2, 我爱你，baby under "wǒ ài nǐ ， baby" (no slices: the TV's own; the comma goes to no word), from 5 s.
	const two: [number, number][] = [
		[0, 1],
		[1, 2],
		[2, 4],
		[5, 9]
	];
	const twoReading: [number, number][] = [
		[0, 2],
		[3, 5],
		[6, 8],
		[11, 15]
	];
	const samples = [
		...[1.1, 1.3, 1.75, 2.0, 2.45, 2.9, 3.35, 3.55].map((s) => ({ s, words: one, reading: oneReading })),
		...[5.1, 5.3, 5.75, 6.2, 6.45, 6.9, 7.1].map((s) => ({ s, words: two, reading: twoReading }))
	];
	// Within 0.15 of a word: both are measured one line ahead at the smaller size and drawn in % at the sung one, and a
	// short syllable (`ài`, ~20 px) moves a pixel or so between the two sizes. The timing itself is exact (below).
	const off: string[] = [];
	for (const { s, words, reading } of samples) {
		await at(page, s);
		const p = await progress(page, words, reading);
		const read = `${s}s: words ${p.words.toFixed(2)}, reading ${p.reading.toFixed(2)}`;
		if (Math.abs(p.words - p.reading) > 0.15 || !(p.words > 0)) off.push(read);
		if (Math.floor(p.words + 0.02) !== Math.floor(p.reading + 0.02)) off.push(`${read} (another word)`);
	}
	expect(off, off.join('\n')).toEqual([]);
	// The two pairs run on one clock: the same duration and the same keyframe times, a word's edges at its start and end.
	for (const s of [2, 6]) {
		await at(page, s);
		const timing = await cur(page).evaluate((ly) =>
			['.row', '.sub-row'].map((sel) => {
				const a = ly.querySelector(`${sel} .ly-wipe`)!.getAnimations()[0]!;
				const e = a.effect as KeyframeEffect;
				return {
					ms: e.getTiming().duration,
					at: Number(a.currentTime),
					offsets: e.getKeyframes().map((k) => k.computedOffset)
				};
			})
		);
		expect(timing[1]).toEqual(timing[0]!);
	}
});

test('#5492: the reading fills in the sung colour, rests unsung, and its pair runs only while its line is lit', async ({
	page
}) => {
	await open(page);
	await at(page, 2);
	const look = await cur(page).evaluate((ly) => {
		const fill = (sel: string) => getComputedStyle(ly.querySelector(`${sel} .ly-fill`)!).color;
		return { words: fill('.row'), reading: fill('.sub-row') };
	});
	expect(look.reading).toBe(look.words);
	// DL-BLD-200: two pairs on the lit line (its row and its reading), none on any other line.
	const pairs = await page.evaluate((sel) => {
		const lines = [...document.querySelectorAll(`${sel} .ly`)];
		return lines.map((ly) => ({
			role: ly.getAttribute('data-role'),
			anims: [...ly.querySelectorAll('.ly-wipe, .ly-fill')].flatMap((e) => e.getAnimations()).length
		}));
	}, CASE);
	expect(pairs.filter((l) => l.anims > 0)).toEqual([{ role: 'cur', anims: 4 }]);
	// The next line's reading rests unsung: its clip is all the way left.
	const rest = await page.evaluate((sel) => {
		const wipe = document.querySelector(`${sel} .ly[data-role="next"] .sub-row .ly-wipe`)!;
		return new DOMMatrix(getComputedStyle(wipe).transform).m41 / wipe.getBoundingClientRect().width;
	}, CASE);
	expect(rest).toBeLessThan(-0.99);
});

test('#5492: a reading that does not line up with its words stays still', async ({ page }) => {
	await open(page);
	await at(page, 9.4);
	await expect(cur(page).locator('.ly-base').first()).toHaveText('月亮');
	await expect(cur(page).locator('.sub')).toHaveText('yuè liàng guāng');
	await expect(cur(page).locator('.sub-row')).toHaveCount(0);
});
