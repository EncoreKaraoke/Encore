import { afterAll, beforeAll, expect, test } from 'bun:test';
import {
	clearMeasured,
	fitCol,
	fitPasses,
	fitRow,
	hereTier,
	measuredCount,
	setMeasureContext,
	textWidth
} from '$lib/tv/fit';

// ENC-TVF-005 (TV-10, TVS-14, TVS-15a; 04 §3): the measured fit's arithmetic against fake elements, the text cache and
// the headcount tiers. The browser half (a real row at font scale 1.3, and no pass per frame) is tv-fit.spec.ts.

type Fake = HTMLElement & { w: number; h: number };
const el = (w: number, h = 40): Fake => {
	const e = { w, h, hidden: false, textContent: '', dataset: {} } as unknown as Fake;
	e.getBoundingClientRect = () => ({ width: e.w, height: e.h }) as DOMRect;
	return e;
};
const box = (clientWidth: number, clientHeight = 0) => ({ clientWidth, clientHeight }) as HTMLElement;

const real = globalThis.getComputedStyle;
beforeAll(() => {
	globalThis.getComputedStyle = (() => ({
		columnGap: '8px',
		rowGap: '8px',
		fontWeight: '600',
		fontSize: '24px',
		fontFamily: 'Body'
	})) as unknown as typeof getComputedStyle;
	// Every character is 10 px wide.
	setMeasureContext({ font: '', measureText: (s: string) => ({ width: s.length * 10 }) as TextMetrics });
});
afterAll(() => {
	globalThis.getComputedStyle = real;
	setMeasureContext(null);
});

test('TVS-14: every item that fits shows; past that the oldest go, whole, and "+ n more" says how many', () => {
	const more = el(0);
	// 4 × 100 + 3 gaps = 424 fits 500.
	const four = [el(100), el(100), el(100), el(100)];
	expect(fitRow(box(500), { items: four, more, total: 4 })).toBe(4);
	expect(four.every((i) => !i.hidden)).toBe(true);
	expect(more.hidden).toBe(true);
	// 8 at 100 in 500: k chips + (k-1) gaps + gap + "+ n more" (90 px) must fit, so 3 show.
	const eight = Array.from({ length: 8 }, () => el(100));
	expect(fitRow(box(500), { items: eight, more, total: 8 })).toBe(3);
	expect(eight.map((i) => i.hidden)).toEqual([false, false, false, true, true, true, true, true]);
	expect(more.textContent).toBe('+ 5 more');
	expect(more.hidden).toBe(false);
	// The server counts more than it sends (a total past the items): "+ n more" counts them too.
	expect(fitRow(box(500), { items: eight.slice(0, 2), more, total: 20 })).toBe(2);
	expect(more.textContent).toBe('+ 18 more');
});

test('TVS-14: the kept host chip never hides and takes its room; at least one item always shows', () => {
	const more = el(0);
	const keep = el(200);
	const items = [el(100), el(100), el(100)];
	expect(fitRow(box(400), { items, more, total: 3, keep })).toBe(1);
	expect(keep.hidden).toBe(false);
	// Nothing fits at all: one still shows (never an empty row).
	const huge = [el(900), el(900)];
	expect(fitRow(box(300), { items: huge, more, total: 2 })).toBe(1);
	expect(huge[0]!.hidden).toBe(false);
});

test('#5141: a lone item too wide beside "+ n more" is squeezed, and measured whole again on the next pass', () => {
	const more = el(0);
	const items = [el(300), el(100)];
	// 300 + gap + "+ 1 more" (8 + 80) is past 350: the one kept is marked to give way.
	expect(fitRow(box(350), { items, more, total: 2 })).toBe(1);
	expect(items[0]!.dataset.fitSqueeze).toBe('');
	// A wider row: the mark comes off before the read, and both fit.
	expect(fitRow(box(500), { items, more, total: 2 })).toBe(2);
	expect('fitSqueeze' in items[0]!.dataset).toBe(false);
	// One that fits beside the count is never marked.
	const fit = [el(100), el(100)];
	// 100 + gap + 88 = 196 fits 200; both (208) don't.
	expect(fitRow(box(200), { items: fit, more, total: 2 })).toBe(1);
	expect('fitSqueeze' in fit[0]!.dataset).toBe(false);
});

test('TVS-14: a hidden item keeps the size it had when shown, so a refit can bring it back', () => {
	const more = el(0);
	const items = [el(100), el(100), el(100)];
	fitRow(box(250), { items, more, total: 3 });
	expect(items[2]!.hidden).toBe(true);
	// The row grows (font scale back to 1, a wider column): the hidden one returns at its measured width.
	expect(fitRow(box(400), { items, more, total: 3 })).toBe(3);
	expect(items.every((i) => !i.hidden)).toBe(true);
});

test('TVS-15: after a font-scale change the hidden items are measured again, so a stale size never over-fits', () => {
	const more = el(0);
	const items = [el(100), el(100), el(100), el(100)];
	expect(fitRow(box(420), { items, more, total: 4 })).toBe(3);
	// Font scale 1.3: every chip is now 130 px, the hidden one included.
	for (const i of items) i.w = 130;
	clearMeasured();
	// 2 × 130 + gap + "+ 2 more" fits 420; 3 would not. With the old 100 px size kept, 3 would wrongly show.
	expect(fitRow(box(420), { items, more, total: 4 })).toBe(2);
	expect(more.textContent).toBe('+ 2 more');
});

test('fitCol: by height, from the end; with a drop order, those first', () => {
	const more = el(0, 30);
	const rows = [el(0, 40), el(0, 40), el(0, 40), el(0, 40), el(0, 40)];
	// 5 × 40 + 4 gaps = 232 over 200: drop from the end while counting "+ n more".
	expect(fitCol(box(0, 200), { items: rows, more, total: 5 })).toBe(3);
	expect(more.textContent).toBe('+ 2 more');
	const title = el(0, 60);
	const sub = el(0, 30);
	const body = el(0, 80);
	expect(fitCol(box(0, 160), { items: [title, body], dropOrder: [sub] })).toBe(2);
	expect(sub.hidden).toBe(true);
	expect(title.hidden || body.hidden).toBe(false);
});

test('TVS-15a: text is measured once and kept, at most 500 entries, until the faces or the scale change', () => {
	clearMeasured();
	let calls = 0;
	setMeasureContext({ font: '', measureText: (s: string) => (calls++, { width: s.length * 10 } as TextMetrics) });
	expect(textWidth('Theo', '600 24px Body')).toBe(40);
	expect(textWidth('Theo', '600 24px Body')).toBe(40);
	expect(calls).toBe(1);
	// Another size is another measurement.
	textWidth('Theo', '600 31.2px Body');
	expect(calls).toBe(2);
	for (let i = 0; i < 600; i++) textWidth(`n${i}`, '600 24px Body');
	expect(measuredCount()).toBe(500);
	clearMeasured();
	expect(measuredCount()).toBe(0);
});

test('04 §3: 1–4 full chips, 5–8 the measured fit, 9 and up bubbles', () => {
	expect([0, 1, 4, 5, 8, 9, 20].map(hereTier)).toEqual(['full', 'full', 'full', 'fit', 'fit', 'bubbles', 'bubbles']);
});

test('the pass counter counts passes', () => {
	const before = fitPasses();
	fitRow(box(500), { items: [el(10)], more: el(0), total: 1 });
	fitCol(box(0, 500), { items: [el(0, 10)] });
	expect(fitPasses() - before).toBe(2);
});
