// `quality(page)`: the design work's quality checks as one Playwright helper (05 §4.5).
// Call `watchQuality(page)` before the first navigation, then `quality(page, opts)` at the state to check.
// It returns one failure per finding; `expectQuality` fails the test with all of them, one per line.
import { expect, type Page } from '@playwright/test';

export type Check =
	| 'errors'
	| 'sideways-scroll'
	| 'clipped-text'
	| 'word-split'
	| 'tap-target'
	| 'contrast'
	| 'colour-name'
	| 'reduced-motion'
	| 'motion-budget'
	| 'main-action'
	| 'focus'
	| 'copy';

export interface Failure {
	check: Check;
	message: string;
}

export interface QualityOptions {
	/** `tv` raises targets to 48 px and the motion budget to 1.5 s; `admin` is exempt from the copy check. */
	surface?: 'phone' | 'wide' | 'admin' | 'tv';
	/** Elements allowed to scroll sideways (the shelf rails). */
	scrollX?: string;
	/** Elements whose animations may pass the motion budget (OD-03). */
	motionExceptions?: string;
	/** Progress fills, the one motion reduced motion keeps. */
	progress?: string;
	/** The screen's primary button; when given, it must be inside the viewport without scrolling (R4A-01). */
	mainAction?: string;
	/** Rendered strings allowed to name the app (OD-20).
	 *  shortcut: strings, not catalogue keys, until the copy catalogue lands; then pass the allowlist's values. */
	encoreAllowed?: readonly string[];
	/** Checks not to run, each with a reason in the caller. */
	skip?: readonly Check[];
}

type Resolved = Required<Omit<QualityOptions, 'skip'>>;

const DEFAULTS: Resolved = {
	surface: 'phone',
	scrollX: '[data-shelf] ul',
	motionExceptions: '[data-motion-exception]',
	progress: '[role=progressbar], [data-progress]',
	mainAction: '',
	encoreAllowed: []
};

const errorLog = new WeakMap<Page, string[]>();

/** Starts collecting JS errors, console errors and every animation the page runs. Call before `goto`. */
export async function watchQuality(page: Page): Promise<void> {
	const errors: string[] = [];
	errorLog.set(page, errors);
	page.on('pageerror', (e) => errors.push(`JS error: ${e.message}`));
	page.on('console', (m) => m.type() === 'error' && errors.push(`console error: ${m.text()}`));
	await page.addInitScript(recordAnimations);
}

/** The app's 130 % text (G-35, `html[data-text=130]`) and the prototypes' (`html.style.fontSize`), both. */
export async function setBigText(page: Page, on: boolean): Promise<void> {
	await page.evaluate((big) => {
		const html = document.documentElement;
		html.style.fontSize = big ? '130%' : '';
		if (big) html.dataset.text = '130';
		else delete html.dataset.text;
	}, on);
}

export async function quality(page: Page, options: QualityOptions = {}): Promise<Failure[]> {
	const errors = errorLog.get(page);
	if (!errors) throw new Error('quality(page): call watchQuality(page) before the page loads');
	const { skip: _skip, ...given } = options;
	const opts: Resolved = { ...DEFAULTS, ...given };
	const skip = new Set(options.skip ?? []);
	const failures: Failure[] = errors.map((message) => ({ check: 'errors', message }));
	// Measure what stays on screen: let finite animations (a sign's fade-in) end first, capped at 5 s.
	await page.evaluate(() =>
		Promise.race([
			Promise.all(
				document
					.getAnimations()
					.filter((a) => Number.isFinite(a.effect?.getComputedTiming().iterations))
					.map((a) => a.finished.catch(() => undefined))
			),
			new Promise((done) => setTimeout(done, 5_000))
		]).then(() => undefined)
	);
	// Then any fade those endings started: a live lyric stage's wipe pair ends at the line change, which fades the new
	// row in (T-04 §8, #3684), so a scan straight after read it part-way (#3705). Until no finite opacity animation
	// runs, capped at 2 s; a wipe animates transform only, so it is not waited on.
	await page.evaluate(async () => {
		const deadline = Date.now() + 2_000;
		const fades = () =>
			document.getAnimations().filter((a) => {
				const effect = a.effect as KeyframeEffect | null;
				return (
					a.playState === 'running' &&
					Number.isFinite(effect?.getComputedTiming().iterations) &&
					(effect?.getKeyframes().some((k) => 'opacity' in k) ?? false)
				);
			});
		for (let now = fades(); now.length && Date.now() < deadline; now = fades())
			await Promise.race([
				Promise.all(now.map((a) => a.finished.catch(() => undefined))),
				new Promise((done) => setTimeout(done, deadline - Date.now()))
			]);
	});
	failures.push(...(await page.evaluate(scan, opts)));
	// Last: walking the focus order moves focus.
	if (!skip.has('focus')) failures.push(...(await focusWalk(page)));
	return failures.filter((f) => !skip.has(f.check));
}

export const formatFailures = (failures: Failure[]): string =>
	failures.map((f) => `[${f.check}] ${f.message}`).join('\n');

export async function expectQuality(page: Page, options?: QualityOptions): Promise<void> {
	const failures = await quality(page, options);
	expect(failures.length, `quality(page) found:\n${formatFailures(failures)}`).toBe(0);
}

interface AnimRecord {
	what: string;
	ms: number;
	finite: boolean;
	el: Element | null;
}

/** Init script: every animation the page starts, read when it starts, so one that ended before the scan still counts. */
function recordAnimations(): void {
	const seen = new WeakSet<Animation>();
	const log: AnimRecord[] = [];
	(window as unknown as { __encAnimations: () => AnimRecord[] }).__encAnimations = () => {
		take();
		return log;
	};
	function take(): void {
		for (const a of document.getAnimations()) {
			if (seen.has(a)) continue;
			seen.add(a);
			const effect = a.effect as KeyframeEffect | null;
			if (!effect) continue;
			const timing = effect.getComputedTiming();
			const el = effect.target;
			const name = (a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty ?? a.id ?? 'animation';
			log.push({
				what: `${name} on ${el ? describe(el) : '?'}`,
				// Per iteration, never summed over iterations (05 §4.5, 02 §5.2).
				ms: Number(timing.duration) + (timing.delay ?? 0),
				finite: Number.isFinite(timing.iterations),
				el
			});
		}
	}
	function describe(el: Element): string {
		const id = el.id ? `#${el.id}` : '';
		const cls =
			typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).join('.')}` : '';
		return `${el.tagName.toLowerCase()}${id}${cls}`;
	}
	for (const type of ['animationstart', 'transitionrun']) document.addEventListener(type, take, true);
	const animate = Element.prototype.animate;
	Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
		const a = animate.apply(this, args);
		take();
		return a;
	};
}

/** Every check that reads the page as it stands. Runs in the page, so it is self-contained. */
function scan(opts: Resolved): Failure[] {
	const out: Failure[] = [];
	const fail = (check: Check, message: string) => out.push({ check, message });
	const tv = opts.surface === 'tv';
	const vw = document.documentElement.clientWidth;

	const describe = (el: Element): string => {
		const id = el.id ? `#${el.id}` : '';
		const cls =
			typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).join('.')}` : '';
		const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
		return `${el.tagName.toLowerCase()}${id}${cls}${text ? ` "${text}"` : ''}`;
	};
	// Visually hidden on purpose (a screen-reader-only 1 px box) counts as not shown.
	const srOnly = (el: Element): boolean => {
		for (let a: Element | null = el; a && a !== document.body; a = a.parentElement) {
			const r = a.getBoundingClientRect();
			if ((r.width <= 1 || r.height <= 1) && getComputedStyle(a).overflow !== 'visible') return true;
		}
		return false;
	};
	const shown = (el: Element): boolean => {
		const r = el.getBoundingClientRect();
		return (
			r.width > 1 &&
			r.height > 1 &&
			el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
			!srOnly(el)
		);
	};

	// Visible text nodes, once, for the text checks.
	const texts: Text[] = [];
	const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
	for (let n = walker.nextNode(); n; n = walker.nextNode()) {
		const t = n as Text;
		if (t.data.trim() && t.parentElement && shown(t.parentElement)) texts.push(t);
	}
	const rectsOf = (node: Node, start = 0, end?: number): DOMRect[] => {
		const range = document.createRange();
		range.setStart(node, start);
		range.setEnd(node, end ?? (node as Text).length);
		return [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
	};

	// Sideways scroll.
	const se = document.scrollingElement ?? document.documentElement;
	if (se.scrollWidth > se.clientWidth + 1)
		fail('sideways-scroll', `the page scrolls sideways: ${se.scrollWidth} px of content in ${se.clientWidth} px`);
	for (const el of document.body.querySelectorAll('*')) {
		const s = getComputedStyle(el);
		if (!['auto', 'scroll'].includes(s.overflowX) || el.scrollWidth <= el.clientWidth + 1 || !shown(el)) continue;
		if (opts.scrollX && el.matches(opts.scrollX)) continue;
		fail('sideways-scroll', `${describe(el)} scrolls sideways (${el.scrollWidth} px in ${el.clientWidth} px)`);
	}

	// Clipped text: cut by an `overflow` ancestor, unless that cut is an ellipsis or a line clamp.
	const intended = (el: Element): boolean => {
		const s = getComputedStyle(el);
		return s.textOverflow === 'ellipsis' || (s.webkitLineClamp !== 'none' && s.webkitLineClamp !== '');
	};
	for (const t of texts) {
		const rects = rectsOf(t);
		// A box marked data-clip-ok cuts its text on purpose (the TV lyric wipe's sung duplicate, TV-21).
		if (!rects.length || t.parentElement!.closest('[data-clip-ok]')) continue;
		for (let a: Element | null = t.parentElement; a && a !== document.body; a = a.parentElement) {
			const s = getComputedStyle(a);
			if ([s.overflowX, s.overflowY].some((o) => o === 'auto' || o === 'scroll')) break;
			if (![s.overflowX, s.overflowY].some((o) => o === 'hidden' || o === 'clip')) continue;
			const box = a.getBoundingClientRect();
			const left = box.left + a.clientLeft;
			const top = box.top + a.clientTop;
			const right = left + a.clientWidth;
			const bottom = top + a.clientHeight;
			const inside = rects.some((r) => r.right > left && r.left < right && r.bottom > top && r.top < bottom);
			const cut = rects.some(
				(r) => r.left < left - 1 || r.right > right + 1 || r.top < top - 1 || r.bottom > bottom + 1
			);
			// Wholly outside is hidden on purpose (a collapsed part), not clipped.
			if (inside && cut && !intended(a) && !intended(t.parentElement!)) {
				fail('clipped-text', `"${t.data.trim().slice(0, 40)}" is cut by ${describe(a)}`);
				break;
			}
		}
	}

	// Words split mid-word across lines (long names may break: overflow-wrap:anywhere).
	for (const t of texts) {
		if (getComputedStyle(t.parentElement!).overflowWrap === 'anywhere') continue;
		for (const m of t.data.matchAll(/[\p{L}\p{N}']{2,}/gu)) {
			const tops = new Set(rectsOf(t, m.index, m.index + m[0].length).map((r) => Math.round(r.top)));
			if (tops.size > 1) fail('word-split', `"${m[0]}" breaks across lines in ${describe(t.parentElement!)}`);
		}
	}

	// Tap targets.
	const min = tv ? 48 : 44;
	const targets =
		'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], ' +
		'[role=switch], [role=checkbox], [role=radio], [role=menuitem], [role=option], [tabindex]:not([tabindex="-1"])';
	for (const el of document.body.querySelectorAll(targets)) {
		if (!shown(el) || el.closest('[inert], [aria-hidden=true]')) continue;
		const r = el.getBoundingClientRect();
		if (r.width < min - 0.5 || r.height < min - 0.5)
			fail(
				'tap-target',
				`${describe(el)} is ${Math.round(r.width)} × ${Math.round(r.height)} px, under ${min} × ${min}`
			);
	}

	// Contrast against the nearest solid background, every colour format resolved by a canvas.
	const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', {
		willReadFrequently: true
	})!;
	const rgba = (css: string): [number, number, number, number] => {
		ctx.clearRect(0, 0, 1, 1);
		ctx.fillStyle = '#000';
		ctx.fillStyle = css;
		ctx.fillRect(0, 0, 1, 1);
		const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
		return [r, g, b, a / 255];
	};
	const over = (top: number[], bottom: number[]): number[] =>
		[0, 1, 2].map((i) => top[i] * top[3] + bottom[i] * (1 - top[3]));
	const lum = (c: number[]): number => {
		const [r, g, b] = c.map((v) => {
			const s = v / 255;
			return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const background = (el: Element): number[] => {
		const layers: number[][] = [];
		for (let a: Element | null = el; a; a = a.parentElement) {
			const c = rgba(getComputedStyle(a).backgroundColor);
			if (c[3] === 0) continue;
			layers.push(c);
			if (c[3] >= 0.999) break;
		}
		let bg = [255, 255, 255];
		for (const c of layers.reverse()) bg = over(c, bg);
		return bg;
	};
	const checkedContrast = new Set<Element>();
	for (const t of texts) {
		const el = t.parentElement!;
		if (checkedContrast.has(el)) continue;
		checkedContrast.add(el);
		const s = getComputedStyle(el);
		if (s.backgroundClip === 'text' || s.webkitTextFillColor === 'transparent') continue;
		let opacity = 1;
		for (let a: Element | null = el; a; a = a.parentElement) opacity *= Number(getComputedStyle(a).opacity);
		const fg = rgba(s.color);
		fg[3] *= opacity;
		// Drawn at under half an 8-bit step, it paints nothing (TV-74's unshown looks sit at 0.001, #3682).
		if (fg[3] * 255 < 0.5) continue;
		const bg = background(el);
		const l1 = lum(over(fg, bg));
		const l2 = lum(bg);
		const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
		const px = parseFloat(s.fontSize);
		const large = px >= 24 || (px >= 18.66 && Number(s.fontWeight) >= 700);
		const dim = !!el.closest(':disabled, [aria-disabled=true]');
		const need = large || dim ? 3 : 4.5;
		if (ratio < need - 0.005)
			fail(
				'contrast',
				`${describe(el)} is ${ratio.toFixed(2)} : 1, under ${need} : 1 (${s.color} on rgb(${bg.map(Math.round).join(', ')}))`
			);
	}

	// Colour with a name: a singer colour is never shown without the person's name in the same chip (#2203). Any name
	// in the coloured element itself (its label or text) counts. In the chip around it, a name counts only if it starts
	// with the initial the colour shows, so a song title in the same row is not taken for the person.
	const words = (s: string) => s.match(/\p{Lu}\p{Ll}+/gu) ?? [];
	const nameIn = (el: Element | null, initial: string): boolean => {
		if (!el) return false;
		const clone = el.cloneNode(true) as Element;
		clone.querySelectorAll('[aria-hidden=true]').forEach((n) => n.remove());
		// Initials are capitals only; a name has a lower-case letter.
		const found = [...words(el.getAttribute('aria-label') ?? ''), ...words(clone.textContent ?? '')];
		return found.some((w) => !initial || w.startsWith(initial));
	};
	// A colour a class sets is found from the stylesheets: every rule that paints with a singer token.
	const painted: string[] = [];
	const walk = (rules: CSSRuleList) => {
		for (const r of rules) {
			if (r instanceof CSSStyleRule && /:\s*[^;]*var\(--enc-color-singer-/.test(r.style.cssText))
				painted.push(r.selectorText);
			if ('cssRules' in r && (r as CSSGroupingRule).cssRules) walk((r as CSSGroupingRule).cssRules);
		}
	};
	for (const sheet of document.styleSheets) {
		try {
			walk(sheet.cssRules);
		} catch {
			// A cross-origin sheet cannot be read; the app serves none.
		}
	}
	const coloured = new Set(document.body.querySelectorAll('[style*="--enc-color-singer-"], [data-singer-colour]'));
	for (const sel of painted) {
		try {
			for (const el of document.body.querySelectorAll(sel)) coloured.add(el);
		} catch {
			// A selector this engine cannot run (a nesting or a pseudo-element) colours nothing it can query.
		}
	}
	for (const el of coloured) {
		if (!shown(el)) continue;
		const shownText = (
			el.getAttribute('aria-hidden') === 'true'
				? (el.textContent ?? '')
				: [...el.querySelectorAll('[aria-hidden=true]')].map((n) => n.textContent ?? '').join('')
		).trim();
		const initial = /^\p{Lu}$/u.test(shownText) ? shownText : '';
		if (!nameIn(el, '') && !nameIn(el.parentElement, initial))
			fail('colour-name', `${describe(el)} shows a singer colour with no name beside it`);
	}

	// Motion: per-iteration timing of every finite animation the page ran.
	const anims = (window as unknown as { __encAnimations?: () => AnimRecord[] }).__encAnimations?.() ?? [];
	const reduced =
		matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduce';
	const budget = tv ? 1500 : 400;
	for (const a of anims) {
		if (!a.finite) continue;
		const excepted = !!a.el?.closest(opts.motionExceptions || ':not(*)');
		if (reduced && a.ms > 1 && !a.el?.closest(opts.progress || ':not(*)'))
			fail('reduced-motion', `${a.what} runs ${a.ms} ms with reduced motion on`);
		if (a.ms > budget && !excepted) fail('motion-budget', `${a.what} runs ${a.ms} ms, over the ${budget} ms budget`);
	}

	// Main action in reach, at the page's own scroll.
	if (opts.mainAction) {
		const el = [...document.querySelectorAll(opts.mainAction)].find(shown);
		const r = el?.getBoundingClientRect();
		if (!el || !r) fail('main-action', `no visible main action matches ${opts.mainAction}`);
		else if (r.top < 0 || r.left < 0 || r.bottom > innerHeight + 0.5 || r.right > vw + 0.5)
			fail('main-action', `${describe(el)} is outside the ${vw} × ${innerHeight} viewport without scrolling`);
	}

	// Sheets focus their title.
	for (const d of document.querySelectorAll('[role=dialog], [role=alertdialog], dialog[open]')) {
		if (!shown(d)) continue;
		const f = document.activeElement;
		if (!f || !d.contains(f) || !f.matches('h1, h2, h3, h4, h5, h6, [role=heading]'))
			fail('focus', `${describe(d)} is open but focus is on ${f ? describe(f) : 'nothing'}, not its title`);
	}

	// Copy: guest and TV text never say "machine" or "worker", nor "Encore" outside the allowlist (AR-38, OD-20).
	if (opts.surface !== 'admin') {
		const seen = new Set<Element>();
		for (const t of texts) {
			const el = t.parentElement!;
			if (seen.has(el)) continue;
			seen.add(el);
			let text = el.textContent ?? '';
			for (const s of opts.encoreAllowed) text = text.split(s).join(' ');
			for (const word of [/\bmachines?\b/i, /\bworkers?\b/i, /\bEncore\b/i]) {
				const m = text.match(word);
				if (m) fail('copy', `"${m[0]}" in guest text: ${describe(el)}`);
			}
		}
		for (const el of document.body.querySelectorAll('[aria-label], [placeholder], [title]')) {
			for (const attr of ['aria-label', 'placeholder', 'title']) {
				let v = el.getAttribute(attr) ?? '';
				for (const s of opts.encoreAllowed) v = v.split(s).join(' ');
				const m = v.match(/\bmachines?\b|\bworkers?\b|\bEncore\b/i);
				if (m) fail('copy', `"${m[0]}" in ${attr} of ${describe(el)}`);
			}
		}
	}
	return out;
}

/** Tabs through the page: every stop shows a ring, and the order follows reading order (top to bottom, then
 *  left to right within a column). */
async function focusWalk(page: Page): Promise<Failure[]> {
	const count = await page.evaluate(() => {
		const els = document.body.querySelectorAll<HTMLElement>('*');
		let n = 0;
		for (const el of els) {
			if (el.tabIndex < 0) continue;
			const s = getComputedStyle(el);
			el.dataset.encQ = String(n++);
			el.dataset.encQOutline = `${s.outlineStyle}|${s.outlineWidth}|${s.outlineColor}`;
			el.dataset.encQRest = `${s.boxShadow}|${s.borderColor}|${s.backgroundColor}`;
		}
		return n;
	});
	const stops: {
		id: string;
		what: string;
		docked: boolean;
		/** The stop's nearest scrolling box ('page' for none): positions only order stops within one. */
		scroller: string;
		ring: boolean;
		x: number;
		y: number;
		w: number;
		h: number;
	}[] = [];
	// Every stop: the walk ends where focus comes back round (or leaves the page), never at a fixed count (#2203).
	for (let i = 0; i < count + 1; i++) {
		await page.keyboard.press('Tab');
		const stop = await page.evaluate(() => {
			const el = document.activeElement as HTMLElement | null;
			if (!el || el === document.body || el.dataset.encQ === undefined) return null;
			// A ring that fades in is read where it ends: in the Tab's own frame its transition hasn't started and the
			// rest look still shows (SlotPicker's outline-color from transparent, #5447).
			for (const a of el.getAnimations()) if (a instanceof CSSTransition) a.finish();
			const s = getComputedStyle(el);
			// A ring is a change on focus: a visible outline that wasn't there at rest, or a new shadow, border or fill.
			// A transparent outline (Tailwind's outline-hidden) is no outline.
			const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!;
			const drawn = (cs: CSSStyleDeclaration) => {
				ctx.clearRect(0, 0, 1, 1);
				ctx.fillStyle = cs.outlineColor;
				ctx.fillRect(0, 0, 1, 1);
				return (
					cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0 && ctx.getImageData(0, 0, 1, 1).data[3] > 0
				);
			};
			const outline = drawn(s) && `${s.outlineStyle}|${s.outlineWidth}|${s.outlineColor}` !== el.dataset.encQOutline;
			const changed = `${s.boxShadow}|${s.borderColor}|${s.backgroundColor}` !== el.dataset.encQRest;
			// A code input draws its ring on the box being typed into, which is only marked active while it has focus
			// (G-02, #3755), not on the input itself.
			const slot =
				el instanceof HTMLInputElement
					? el.closest('[role="group"]')?.querySelector('[data-slot="input-otp-slot"][data-active="true"]')
					: null;
			for (const a of slot?.getAnimations() ?? []) if (a instanceof CSSTransition) a.finish();
			const standIn = !!slot && drawn(getComputedStyle(slot));
			const r = el.getBoundingClientRect();
			// Content coordinates: undo every scroll the focus move caused, so a rail scrolling sideways keeps order.
			let x = r.left + scrollX;
			let y = r.top + scrollY;
			let docked = false;
			let scroller: HTMLElement | null = null;
			for (let a: Element | null = el; a; a = a.parentElement) {
				x += a === el ? 0 : a.scrollLeft;
				y += a === el ? 0 : a.scrollTop;
				const cs = getComputedStyle(a);
				docked ||= ['fixed', 'sticky'].includes(cs.position);
				if (!scroller && a !== el && /(auto|scroll)/.test(cs.overflowY) && a.scrollHeight > a.clientHeight)
					scroller = a as HTMLElement;
			}
			if (scroller) scroller.dataset.encQScroll ??= String(document.querySelectorAll('[data-enc-q-scroll]').length);
			const label = el.getAttribute('aria-label') || el.textContent || '';
			const text = label.trim().replace(/\s+/g, ' ').slice(0, 40);
			return {
				id: el.dataset.encQ,
				what: `${el.tagName.toLowerCase()}${text ? ` "${text}"` : ''}`,
				docked,
				scroller: scroller?.dataset.encQScroll ?? 'page',
				ring: outline || changed || standIn,
				x,
				y,
				w: r.width,
				h: r.height
			};
		});
		if (!stop || stops.some((s) => s.id === stop.id)) break;
		stops.push(stop);
	}
	await page.evaluate(() => {
		for (const el of document.querySelectorAll<HTMLElement>('[data-enc-q]')) {
			delete el.dataset.encQ;
			delete el.dataset.encQOutline;
			delete el.dataset.encQRest;
		}
		for (const el of document.querySelectorAll<HTMLElement>('[data-enc-q-scroll]')) delete el.dataset.encQScroll;
	});
	const out: Failure[] = [];
	for (const s of stops) if (!s.ring) out.push({ check: 'focus', message: `${s.what} shows no focus ring` });
	const tol = 4;
	for (let i = 1; i < stops.length; i++) {
		const [a, b] = [stops[i - 1], stops[i]];
		// Docked bars (fixed or sticky) sit outside the flow, so their place on screen says nothing of reading order.
		if (a.docked || b.docked) continue;
		// Two scrolling regions (a list and the bar under it) have no order by position between them.
		if (a.scroller !== b.scroller) continue;
		const sameColumn = b.x < a.x + a.w && a.x < b.x + b.w;
		const sameRow = b.y < a.y + a.h && a.y < b.y + b.h;
		// A stop wholly above (same column), wholly left (same row), or both at once (a diagonal jump back in a grid)
		// is out of order; overlapping boxes, such as a grip on a bar's top edge, have no reading order between them.
		const above = b.y + b.h <= a.y + tol;
		const left = b.x + b.w <= a.x + tol;
		if ((sameColumn && above) || (sameRow && left) || (above && left))
			out.push({ check: 'focus', message: `focus goes from ${a.what} back to ${b.what}, against reading order` });
	}
	return out;
}
