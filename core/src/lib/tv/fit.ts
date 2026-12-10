// SHARED §5 (TV-10, TVS-14, TVS-15, TVS-15a): the measured fit. A row shows every item it can and hides whole items
// from the oldest end, writing "+ n more"; text is never shrunk. Each pass reads first and writes after, so it forces
// no layout between them, and it runs once per change through `frame.ts`'s one rAF chain, never per frame.
// It hides with the `hidden` attribute, so a fitted row's CSS needs `> :global([hidden]) { display: none }`: an item's
// own `display` beats the browser's rule for `[hidden]`.
import { t } from '$lib/copy/en-tv';
import { onFrame } from './frame';

let passes = 0;
/** How many fit passes have run (the "never per frame" counter, TVS-41). */
export const fitPasses = (): number => passes;

/** An item's width or height as last measured while it was shown, and in which measuring generation: a hidden item
 *  keeps its size here until the font scale or the faces change it. */
const sizes = new WeakMap<Element, { w: number; h: number; gen: number }>();
let gen = 0;
function sizeOf(el: HTMLElement): { w: number; h: number } {
	if (!el.hidden) {
		const r = el.getBoundingClientRect();
		const s = { w: r.width, h: r.height, gen };
		sizes.set(el, s);
		return s;
	}
	return sizes.get(el) ?? { w: 0, h: 0 };
}
/** Before a pass reads: a hidden item measured in an older generation (or never) is shown again so it is measured
 *  now. One layout, only after a remeasure; otherwise nothing is written here. */
function unhideStale(els: HTMLElement[]): void {
	for (const el of els) if (el.hidden && sizes.get(el)?.gen !== gen) el.hidden = false;
}
/** A pass's writes, made only when they change something: a write that changes nothing still dirties the layout
 *  (a new text node), so the next pass's first read would force it (#3798). */
export function setHidden(el: HTMLElement, hidden: boolean): void {
	if (el.hidden !== hidden) el.hidden = hidden;
}
function setText(el: HTMLElement, text: string): void {
	if (el.textContent !== text) el.textContent = text;
}
/** The writes of the passes `watchFit` runs together, held until every one of them has read (#3798). */
let held: (() => void)[] | null = null;
/** A pass's writes: inside `watchFit`'s batch they wait until every pass due after that frame has read, so one
 *  pass's hides never force the layout of the next one's reads; outside it they run now. */
export function afterReads(write: () => void): void {
	if (held) held.push(write);
	else write();
}
const gapOf = (el: HTMLElement, axis: 'column' | 'row') =>
	parseFloat(getComputedStyle(el)[axis === 'column' ? 'columnGap' : 'rowGap']) || 0;

export interface FitRowOptions {
	/** Newest first: the oldest are hidden first. */
	items: HTMLElement[];
	more: HTMLElement;
	/** How many there are in all, shown or not (the server may send fewer than it counts). */
	total: number;
	/** Never hidden, and last in the row (the host chip). */
	keep?: HTMLElement;
	/** The "+ n more" words. */
	label?: (n: number) => string;
}

/** TVS-14: shows as many `items` as fit `row`'s width (at least 1), hides the rest whole, and returns how many show. */
export function fitRow(row: HTMLElement, o: FitRowOptions): number {
	passes++;
	const label = o.label ?? t.tv.t02.more;
	unhideStale(o.items);
	// The last pass's squeeze on a lone item comes off first, so it is measured at its own width (one layout, only then).
	const first = o.items[0];
	if (first && 'fitSqueeze' in first.dataset) delete first.dataset.fitSqueeze;
	// Reads.
	const avail = row.clientWidth;
	const gap = gapOf(row, 'column');
	const ws = o.items.map((el) => sizeOf(el).w);
	const keepW = o.keep ? sizeOf(o.keep).w + gap : 0;
	const moreW = (n: number) => textWidth(label(n), fontOf(o.more)) + gap;
	// Fit: the most items, at least one, whose widths, gaps and the "+ n more" (when any are hidden) fit.
	const fits = (k: number) => {
		const used = ws.slice(0, k).reduce((a, w) => a + w, 0) + Math.max(0, k - 1) * gap + keepW;
		return used + (o.total > k ? moreW(o.total - k) : 0) <= avail + 0.5;
	};
	let shown = o.items.length;
	while (shown > 1 && !fits(shown)) shown--;
	// #5141: the one item kept and still too wide is marked `data-fit-squeeze`. A row whose CSS lets that item shrink
	// (a chip's name, to "…") then leaves "+ n more" whole: the browser sizes it, not this estimate.
	const squeeze = !!first && !fits(shown);
	afterReads(() => {
		if (squeeze && first) first.dataset.fitSqueeze = '';
		o.items.forEach((el, i) => setHidden(el, i >= shown));
		const rest = o.total - shown;
		setText(o.more, rest > 0 ? label(rest) : '');
		setHidden(o.more, rest <= 0);
	});
	return shown;
}

/** 04 §3 bubbles (#4689): `row` holds the bubbles (`[data-bubble]`, newest first, overlapped) and then `count` ("n
 *  here"), which never goes; the last bubbles go, at least one kept, until both fit `row`'s width. Read as laid out:
 *  each bubble shown or hidden moves the row's width by one bubble's step (its width less the overlap). */
export function fitBubbles(row: HTMLElement, count: HTMLElement): number {
	passes++;
	const bs = [...row.querySelectorAll<HTMLElement>('[data-bubble]')];
	const first = bs[0];
	if (!first?.parentElement) return 0;
	const avail = row.clientWidth;
	let w =
		first.parentElement.getBoundingClientRect().width + gapOf(row, 'column') + count.getBoundingClientRect().width;
	const step =
		first.getBoundingClientRect().width + (bs[1] ? parseFloat(getComputedStyle(bs[1]).marginInlineStart) : 0);
	let k = bs.filter((b) => !b.hidden).length;
	while (k < bs.length && w + step <= avail + 0.5) [w, k] = [w + step, k + 1];
	while (k > 1 && w > avail + 0.5) [w, k] = [w - step, k - 1];
	afterReads(() => bs.forEach((b, i) => setHidden(b, i >= k)));
	return k;
}

export interface FitColOptions {
	items: HTMLElement[];
	more?: HTMLElement;
	total?: number;
	/** Hide these in this order instead of the items from the end. */
	dropOrder?: HTMLElement[];
	label?: (n: number) => string;
}

/** TVS-14: the same by height. With `dropOrder` it hides those in order until the column fits. */
export function fitCol(col: HTMLElement, o: FitColOptions): number {
	passes++;
	const label = o.label ?? t.tv.t02.more;
	const avail = col.clientHeight;
	const gap = gapOf(col, 'row');
	const all = [...new Set([...o.items, ...(o.dropOrder ?? [])])];
	unhideStale(all);
	const hs = new Map(all.map((el) => [el, sizeOf(el).h]));
	const moreH = o.more ? sizeOf(o.more).h || textHeight(fontOf(o.more)) : 0;
	const total = o.total ?? o.items.length;
	const visible = new Set(all);
	const count = () => o.items.filter((el) => visible.has(el)).length;
	const used = () =>
		[...visible].reduce((a, el) => a + hs.get(el)!, 0) +
		Math.max(0, visible.size - 1) * gap +
		(o.more && total > count() ? moreH + gap : 0);
	// Drop in order until it fits, never the last item.
	for (const el of o.dropOrder ?? [...o.items].reverse()) {
		if (used() <= avail + 0.5) break;
		if (o.items.includes(el) && count() <= 1) break;
		visible.delete(el);
	}
	const shown = count();
	afterReads(() => {
		for (const el of all) setHidden(el, !visible.has(el));
		if (o.more) {
			const rest = total - shown;
			setText(o.more, rest > 0 ? label(rest) : '');
			setHidden(o.more, rest <= 0);
		}
	});
	return shown;
}

// -- TVS-14 by height, read once: a column's own overflow and what each hide takes off it ------------------------
// A pass shows everything, reads the overflow and every candidate's shortening in one batch, works out what to hide,
// and writes the hides once (#3798): a read after each hide would force a layout per item.

/** How far `col` runs past its own height; 0.5 px or less is a fit. */
export const overflowOf = (col: HTMLElement): number => col.scrollHeight - col.clientHeight;

const shownSibling = (el: Element | null, next: boolean): Element | null => {
	while (el && (el as HTMLElement).hidden) el = next ? el.nextElementSibling : el.previousElementSibling;
	return el;
};
/** How far hiding `el` shortens the flow it is in, read while it shows: from its top to the next shown sibling's top
 *  (its height and the gap after it), or, when it is last or `fromEnd`, from the previous one's bottom to its own. A run
 *  hidden from the start, or (`fromEnd`) from the end, adds up. It counts only where `el`'s box sets its parent's
 *  height, up to the column (a flex column, no taller sibling beside it). */
export function shortening(el: HTMLElement, fromEnd = false): number {
	const r = el.getBoundingClientRect();
	const next = fromEnd ? null : shownSibling(el.nextElementSibling, true);
	if (next) return next.getBoundingClientRect().top - r.top;
	const prev = shownSibling(el.previousElementSibling, false);
	return prev ? r.bottom - prev.getBoundingClientRect().bottom : r.height;
}

/** How many of `cuts` (each hide's shortening, in hiding order), at most `most`, bring `over` to a fit, and what
 *  overflow is left. */
export function cutsToFit(over: number, cuts: readonly number[], most = cuts.length): { k: number; over: number } {
	let k = 0;
	while (k < most && over > 0.5) over -= cuts[k++]!;
	return { k, over };
}

/** The line card's fold (T-02, T-13): rows from `k` on hidden, "+ n more" counting them with the rest of `total`. */
export function showRows(rows: readonly HTMLElement[], more: HTMLElement, total: number, k: number): void {
	rows.forEach((r, i) => setHidden(r, i >= k));
	setText(more, total > k ? t.tv.t02.more(total - k) : '');
	setHidden(more, total <= k);
}

/** TVS-14: folds the line card's `rows` from the bottom into "+ n more" until `col` fits, `keep` kept. `over` and
 *  `cuts` (each row's `shortening(row, true)`) were read with every row shown. A "+ n more" that shows only once a row
 *  folds wasn't in that read, so then that first fold is written and the overflow read again. Returns the rows shown. */
export function foldRows(
	col: HTMLElement,
	o: { rows: readonly HTMLElement[]; more: HTMLElement; total: number; keep: number; over: number; cuts: number[] }
): number {
	let { over } = o;
	let k = o.rows.length;
	if (k > o.keep && over > 0.5 && o.more.hidden) {
		showRows(o.rows, o.more, o.total, --k);
		over = overflowOf(col);
	}
	while (k > o.keep && over > 0.5) over -= o.cuts[--k]!;
	showRows(o.rows, o.more, o.total, k);
	return k;
}

/** The corner plate's "Join" / code column (TvCorner) folds when any of `boxes` (elements, or line boxes already
 *  measured) runs under it, so a sign that fills the frame at 1.3 never overlaps it; the QR plate itself stays. With
 *  `keepCode` only the word "Join" folds: guests without a camera join by the code, so where it still overlaps the
 *  corner closes its gap and sets the code at the plate's top (`data-corner-tight`), and the code stays (#4566).
 *  shortcut: nothing here moves the text, so the code stays clear of T-05's hero only because the hero is clamped to 2
 *  lines and the spec's longest case is a 63-character name; a taller hero or a longer name needs the hero to move
 *  down instead. Returns whether the whole label shows. */
export function fitCorner(
	scene: HTMLElement,
	boxes: Iterable<Element | DOMRect>,
	o: { keepCode?: boolean } = {}
): boolean {
	const label = scene.querySelector<HTMLElement>('[data-corner-label]');
	if (!label) return false;
	const word = o.keepCode ? label.querySelector<HTMLElement>('[data-corner-word]') : null;
	const corner = label.closest<HTMLElement>('[data-corner-qr]');
	const rects = [...boxes].map((b) => (b instanceof Element ? b.getBoundingClientRect() : b));
	const hits = () => {
		const l = label.getBoundingClientRect();
		return rects.some((r) => r.left < l.right && r.right > l.left && r.top < l.bottom && r.bottom > l.top);
	};
	label.hidden = false;
	if (word) word.hidden = false;
	if (corner) delete corner.dataset.cornerTight;
	if (!hits()) return true;
	if (word) {
		word.hidden = true;
		if (corner && hits()) corner.dataset.cornerTight = '';
	} else label.hidden = true;
	return false;
}

// -- TVS-15a: text measured once and cached ---------------------------------------------------------------------

const MAX_CACHED = 500;
const widths = new Map<string, number>();
let ctx: Pick<CanvasRenderingContext2D, 'font' | 'measureText'> | null = null;

/** For tests: a measuring context other than the page's offscreen canvas. */
export function setMeasureContext(c: Pick<CanvasRenderingContext2D, 'font' | 'measureText'> | null): void {
	ctx = c;
	widths.clear();
}

/** The width of `text` in a CSS `font`, measured once on an offscreen canvas and kept (≤ 500 entries, oldest out). */
export function textWidth(text: string, font: string): number {
	// A CSS font string never holds a "|".
	const key = `${font}|${text}`;
	const hit = widths.get(key);
	if (hit !== undefined) return hit;
	ctx ??= document.createElement('canvas').getContext('2d');
	if (!ctx) return 0;
	ctx.font = font;
	const w = ctx.measureText(text).width;
	if (widths.size >= MAX_CACHED) widths.delete(widths.keys().next().value!);
	widths.set(key, w);
	return w;
}
/** For tests and the fit: how many widths are kept. */
export const measuredCount = (): number => widths.size;

/** The two things that can change a measured width: the faces loading, and the font scale. Element sizes go stale
 *  too, so the next pass measures every item again. */
export function clearMeasured(): void {
	widths.clear();
	gen++;
}

const fontOf = (el: HTMLElement) => {
	const s = getComputedStyle(el);
	return `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
};
const textHeight = (font: string) => parseFloat(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? '0') * 1.2;

// -- TVS-15: once per change ------------------------------------------------------------------------------------

/** The passes due after the frame, run in one task: every pass reads, then every pass's `afterReads` writes run. */
const due = new Set<() => void>();
let batch: ReturnType<typeof setTimeout> | undefined;
function runDue(): void {
	batch = undefined;
	const passes = [...due];
	due.clear();
	const writes: (() => void)[] = (held = []);
	for (const p of passes) guarded(p);
	held = null;
	for (const w of writes) guarded(w);
}
/** One pass's error doesn't stop the others; it is thrown on its own, as when each pass had its own task. */
function guarded(f: () => void): void {
	try {
		f();
	} catch (e) {
		queueMicrotask(() => {
			throw e;
		});
	}
}

/**
 * Runs `pass` once, just after the next frame, now and on every change that can alter what fits `row`: its parent's size, the
 * visual viewport (a font-scale change), and the faces loading. Membership and name changes call the returned
 * `refit`. Returns the cleanup.
 * A fitted row needs a parent whose size its content doesn't set (a frame box, a grid track): the parent is what is
 * watched, and one that grows with the row never reports the change.
 */
export function watchFit(row: HTMLElement, pass: () => void): { refit: () => void; stop: () => void } {
	let off: (() => void) | null = null;
	const run = () => {
		off = null;
		pass();
	};
	const refit = () => {
		off ??= onFrame(
			() => {
				// The reads wait until that frame is laid out, so a pass never forces a layout inside rAF (TVS-38).
				due.add(run);
				batch ??= setTimeout(runDue, 0);
			},
			{ once: true }
		);
	};
	const remeasure = () => {
		clearMeasured();
		refit();
	};
	const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(remeasure);
	if (row.parentElement) ro?.observe(row.parentElement);
	// A parent in frame units keeps its size when the font scale moves the root size: a 1rem probe sees that.
	if (ro) ro.observe(remProbe());
	globalThis.visualViewport?.addEventListener('resize', remeasure);
	// `fonts.ready` is read only mid-load: Chrome brings style up to date for it, which on a mount is the whole new
	// screen's style inside the snapshot's task (#3067). Later loads end in `loadingdone`.
	const fonts = document.fonts;
	fonts?.addEventListener('loadingdone', remeasure);
	if (fonts?.status === 'loading') void fonts.ready.then(remeasure);
	refit();
	return {
		refit,
		stop: () => {
			off?.();
			due.delete(run);
			ro?.disconnect();
			fonts?.removeEventListener('loadingdone', remeasure);
			globalThis.visualViewport?.removeEventListener('resize', remeasure);
		}
	};
}

let probe: HTMLElement | null = null;
/** One invisible 1rem box per page, whose size is the root font size. */
function remProbe(): HTMLElement {
	if (probe?.isConnected) return probe;
	probe = document.createElement('span');
	probe.setAttribute('aria-hidden', 'true');
	probe.style.cssText = 'position:fixed;inset:0 auto auto 0;inline-size:1rem;block-size:0;visibility:hidden';
	document.body.append(probe);
	return probe;
}

// -- 04 §3: Who's here tiers ------------------------------------------------------------------------------------

/** 04 §3 at 960 × 540: 1–4 full chips, 5–8 the measured fit with "+ n more", 9 and up 8 bubbles and "n here". */
export const hereTier = (count: number): 'full' | 'fit' | 'bubbles' =>
	count <= 4 ? 'full' : count <= 8 ? 'fit' : 'bubbles';
