import { expect, test } from 'bun:test';
import { cutsToFit, foldRows, overflowOf, shortening, showRows } from '$lib/tv/fit';

// #3798 (TVS-14): T-02's and T-13's column fit read the overflow and every hide's shortening once, with everything
// shown, then write the hides once. Here a fake flex column (items `h` tall, `gap` apart) checks that the arithmetic
// hides exactly what a read after each hide would, and how many times the overflow is read.

type Item = HTMLElement & { h: number };
function flow(heights: number[], gap: number, height: number) {
	let reads = 0;
	const items = heights.map((h) => ({ h, hidden: false, textContent: '' }) as unknown as Item);
	const shown = () => items.filter((i) => !i.hidden);
	const used = () => shown().reduce((a, i) => a + i.h, 0) + Math.max(0, shown().length - 1) * gap;
	items.forEach((it, n) => {
		Object.defineProperty(it, 'nextElementSibling', { get: () => items[n + 1] ?? null });
		Object.defineProperty(it, 'previousElementSibling', { get: () => items[n - 1] ?? null });
		it.getBoundingClientRect = () => {
			const before = shown().filter((i) => items.indexOf(i) < n);
			const top = before.reduce((a, i) => a + i.h + gap, 0);
			return { top, bottom: top + it.h, height: it.h } as DOMRect;
		};
	});
	const col = {
		get scrollHeight() {
			reads++;
			return Math.max(height, used());
		},
		clientHeight: height
	} as unknown as HTMLElement;
	return { items, col, reads: () => reads, used };
}

/** The loop the batched read replaces: hide in order while the column overflows, reading after each hide. */
function eachRead(col: HTMLElement, order: HTMLElement[], most = order.length) {
	let k = 0;
	while (k < most && overflowOf(col) > 0.5) order[k++]!.hidden = true;
	return k;
}

test('#3798: hides from the start, read once, hide what the read-per-hide loop hides', () => {
	for (const height of [100, 150, 190, 230, 300]) {
		const a = flow([30, 40, 50, 60], 10, height);
		const b = flow([30, 40, 50, 60], 10, height);
		const drops = a.items.slice(0, 2);
		const { k } = cutsToFit(
			overflowOf(a.col),
			drops.map((el) => shortening(el))
		);
		drops.forEach((el, i) => (el.hidden = i < k));
		expect(a.reads()).toBe(1);
		expect(k).toBe(eachRead(b.col, b.items.slice(0, 2)));
		expect(a.used()).toBe(b.used());
	}
});

test('#3798: hides from the end, at least `keep`, and "+ n more" counts the folded rows', () => {
	for (const height of [60, 100, 130, 170, 250])
		for (const keep of [0, 1]) {
			const a = flow([20, 20, 20, 20], 5, height);
			const b = flow([20, 20, 20, 20], 5, height);
			const more = { hidden: false, textContent: '' } as HTMLElement;
			showRows(a.items, more, 6, a.items.length);
			const cuts = a.items.map((r) => shortening(r, true));
			const k = foldRows(a.col, { rows: a.items, more, total: 6, keep, over: overflowOf(a.col), cuts });
			expect(a.reads()).toBe(1);
			expect(k).toBe(4 - eachRead(b.col, [...b.items].reverse(), 4 - keep));
			expect(a.items.map((r) => r.hidden)).toEqual(b.items.map((r) => r.hidden));
			expect(more.textContent).toBe(`+ ${6 - k} more`);
		}
});

test('#3798: a "+ n more" hidden at the full read is shown with the first fold and the overflow read again', () => {
	const a = flow([20, 20, 20], 5, 40);
	const more = { hidden: true, textContent: '' } as HTMLElement;
	const cuts = a.items.map((r) => shortening(r, true));
	expect(foldRows(a.col, { rows: a.items, more, total: 3, keep: 1, over: overflowOf(a.col), cuts })).toBe(1);
	expect(a.reads()).toBe(2);
	expect(more.hidden).toBe(false);
	expect(more.textContent).toBe('+ 2 more');
	// Nothing to fold: the fold writes nothing, so the layout stays clean.
	const fit = flow([20], 5, 40);
	const quiet = { hidden: true, textContent: '' } as HTMLElement;
	showRows(fit.items, quiet, 1, 1);
	expect(
		foldRows(fit.col, { rows: fit.items, more: quiet, total: 1, keep: 1, over: overflowOf(fit.col), cuts: [0] })
	).toBe(1);
	expect(quiet.hidden).toBe(true);
	expect(quiet.textContent).toBe('');
});
