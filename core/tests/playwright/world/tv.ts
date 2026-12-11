// The TV acceptance harness (ENC-TVP-001; SHARED §12, TVS-35 to TVS-40; 04 §8, §9). Every TV number is proved on a
// desktop Chromium at 960 × 540, DPR 2, by script: `tvQuality` (text fit), `tvBudget` (DOM, promoted layers,
// animations), `tvPerf` (a throttled trace: long tasks, frame gaps, layout in rAF), `tvDamage` (no paint outside the
// exempt boxes between lyric lines) and `paintGuards` (TV-75, TV-76). Each returns its failures as readable lines, so
// a spec can `expect(...).toEqual([])` and read every one. The perf ones run once per rate in `TV_RATES` (TVS-35a).
import { type CDPSession, type Page, type TestInfo } from '@playwright/test';
import { formatFailures, quality, type Failure } from '../../parity/quality';
import { BUDGETS_ON } from './budgets';
import { TV_BUDGETS } from './tv-budgets';
import { countedLayers, slowGaps, splitLongTasks, type LayerSeen } from './tv-perf-rules';
import { FRAME_USERS_MARK } from '../../../src/lib/tv/frame';

export { FRAME_USERS_MARK };

/** TV-36 (#3785): frame.ts's callbacks now, from the newest `FRAME_USERS_MARK` on the page's timeline. It is read off
 *  the bundle a TV loads, so it needs no fixtures build. frame.ts marks its starting 0 as it loads, so no mark at all
 *  is a broken one: it reads -1, and shows in tv-perf's record as that, not as 0 users under budget. */
export const frameUsers = (page: Page): Promise<number> =>
	page.evaluate(
		(name) => (performance.getEntriesByName(name, 'mark').at(-1) as PerformanceMark | undefined)?.detail ?? -1,
		FRAME_USERS_MARK
	);

/** 04 TV-01: the set's viewport, and its DPR. */
export const TV_VIEWPORT = { width: 960, height: 540 } as const;
export const TV_DPR = 2;
/** TVS-35a: two throttled passes, both of which must pass. */
export const TV_RATES = [6, 4] as const;
/** 04 §8 / SHARED §12.1: the base budgets every screen is held to, from `tv-budgets.json`. */
export const TV_BUDGET = TV_BUDGETS.perf;
/** 04 TV-05: text and controls sit inside 48 px left/right and 27 px top/bottom. */
export const TV_SAFE = { x: 48, y: 27 } as const;
/** 04 TV-06: no text under 20 px; a sentence (4+ words outside a `data-tv-role`, DL-BLD-169) not under 24. */
export const TV_FLOOR = { any: 20, body: 24 } as const;

/** TVS-35: each screen spec runs every state over this matrix. */
export const TV_CROWDS = ['crowd3', 'crowd8', 'crowd13', 'crowd20'] as const;
export const TV_HOSTS = ['none', 'alex'] as const;
export const TV_SCALES = [1, 1.3] as const;
export interface TvCase {
	crowd: (typeof TV_CROWDS)[number];
	host: (typeof TV_HOSTS)[number];
	scale: (typeof TV_SCALES)[number];
}
/** Every crowd × host × font scale, in a stable order, for a screen spec's `for (const c of tvMatrix())`. */
export const tvMatrix = (): TvCase[] =>
	TV_CROWDS.flatMap((crowd) => TV_HOSTS.flatMap((host) => TV_SCALES.map((scale) => ({ crowd, host, scale }))));
/** A case as a test title part, e.g. `crowd8 host=alex ×1.3`. */
export const caseName = (c: TvCase): string => `${c.crowd} host=${c.host} ×${c.scale}`;

/** TVS-35: Android font scale reaches the page as a larger root size (04 TV-02, TV-04). */
export async function setTvScale(page: Page, scale: number): Promise<void> {
	if (scale === 1) return;
	// Important: the user's font scale wins over the page's own root rule, as Android's does.
	await page.addStyleTag({ content: `html{font-size:calc(min(100vw / 60, 100vh / 33.75) * ${scale}) !important}` });
}

// ── TVS-36 tvQuality ────────────────────────────────────────────────────────────────────────────────────────────

/** TVS-36: `quality(page)`'s errors and clipped text at the TV's sizes, plus overflow, the safe frame, overlapping
 *  text and the type floor. Call `watchQuality(page)` before the page loads. */
export async function tvQuality(page: Page): Promise<string[]> {
	const base: Failure[] = await quality(page, {
		surface: 'tv',
		// The TV has no focus order but T-07's (TVS-44 times it), no phone copy rules and no main action.
		skip: ['focus', 'copy', 'main-action', 'tap-target', 'colour-name', 'contrast', 'word-split']
	});
	const own = await page.evaluate(
		({ safe, floor }) => {
			const out: string[] = [];
			const name = (el: Element) => {
				const id = el.id ? `#${el.id}` : '';
				const region = el.closest('[data-region]')?.getAttribute('data-region');
				return `<${el.tagName.toLowerCase()}${id}>${region ? ` in [data-region=${region}]` : ''} "${(el.textContent ?? '').trim().slice(0, 40)}"`;
			};
			const W = innerWidth;
			const H = innerHeight;
			const texts: { el: Element; r: DOMRect }[] = [];
			for (const el of document.body.querySelectorAll('*')) {
				const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
				if (!own) continue;
				const cs = getComputedStyle(el);
				if (cs.visibility === 'hidden' || cs.display === 'none') continue;
				// A look drawn invisible but painted ahead, so a switch is opacity only (BottomBand's --unshown, #3604).
				if (parseFloat(cs.opacity) < 0.01) continue;
				const r = el.getBoundingClientRect();
				if (!r.width || !r.height) continue;
				// Screen-reader-only on purpose (a 1 px clipped box, TvBubbles' names) is not shown, as quality() reads it.
				if (r.width <= 1 && r.height <= 1 && cs.overflow !== 'visible') continue;
				texts.push({ el, r });
				const px = parseFloat(cs.fontSize);
				// DL-BLD-169: a sentence is a text node of 4+ words outside a name, title or sign (`data-tv-role`).
				const words = [...el.childNodes]
					.filter((n) => n.nodeType === 3)
					.map((n) => n.textContent!)
					.join(' ')
					.split(/\s+/)
					.filter(Boolean).length;
				const sentence = (words >= 4 && !el.closest('[data-tv-role]')) || el.closest('[data-tv-text="body"]');
				const min = sentence ? floor.body : floor.any;
				if (px < min) out.push(`type floor: ${name(el)} is ${px} px, under ${min} px`);
				if (cs.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'visible')
					out.push(`overflow: ${name(el)} is ${el.scrollWidth} px wide in a ${el.clientWidth} px box`);
				if (r.left < safe.x - 0.5 || r.top < safe.y - 0.5 || r.right > W - safe.x + 0.5 || r.bottom > H - safe.y + 0.5)
					out.push(
						`safe frame: ${name(el)} at ${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)} is outside ${safe.x}/${safe.y} px`
					);
			}
			for (let i = 0; i < texts.length; i++)
				for (let j = i + 1; j < texts.length; j++) {
					const a = texts[i]!;
					const b = texts[j]!;
					if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
					// A lyric row's sung colour is a duplicate of its words drawn over them (TV-21, C11's `.ly-wipe`).
					if (a.el.closest('[data-clip-ok]') || b.el.closest('[data-clip-ok]')) continue;
					// Two decorative siblings drawn over each other on purpose: a duet chip's overlapped avatars (C7).
					const deco = (el: Element) => el.getAttribute('aria-hidden') === 'true';
					if (deco(a.el) && deco(b.el) && a.el.parentElement === b.el.parentElement) continue;
					const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
					const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
					if (x > 8 && y > 8)
						out.push(`overlap: ${name(a.el)} and ${name(b.el)} overlap ${Math.round(x)} × ${Math.round(y)} px`);
				}
			return out;
		},
		{ safe: TV_SAFE, floor: TV_FLOOR }
	);
	return [...formatFailures(base).split('\n').filter(Boolean), ...own];
}

// ── TVS-37 tvBudget ─────────────────────────────────────────────────────────────────────────────────────────────

export interface ScreenBudget {
	/** §12.1a `max DOM`, counted on the TV's own tree (`[data-tv-root]` and all in it; the whole document on a page
	 *  without one), so the shared head's preload links don't count against a screen. The global < 800 holds on the
	 *  whole document on top. */
	maxDom?: number;
	/** §12.1a `max layers`; never above 4. */
	maxLayers?: number;
	/** §12.1a `max animations` (running). */
	maxAnimations?: number;
	/** D-48 (TV-67): a TV extra that is on, its `TvExtraDef.budget` on top of the screen's row: "base + that extra".
	 *  Its layers may take the count past 4, as the catalogue allows. */
	extra?: { maxLayers: number; maxAnimations: number };
	/** How long to sample the layer tree, ms. */
	sampleMs?: number;
}

/** Reasons that don't make a layer count: the document's own layers, which every page has (the root, Chrome's
 *  viewport and root scroller; seen on the bare TV frame), and `OverflowScrolling`, a scroller's container layer.
 *  So the page root counts as none of 04 §8's 4, and an inner scroller counts once (its scrolled contents layer), as
 *  the one element it is on screen. */
export const ROOT_REASONS = new Set(['root', 'Root', 'Viewport', 'RootScroller', 'OverflowScrolling']);

/** Whether a layer is a lyric row's mirror (`.ly-fill`): 04 §4.2 and SHARED TVS-28a count a row's clip-and-mirror pair
 *  as ONE wipe layer, so its `.ly-wipe` counts for both (the ruling on #2111). */
async function isMirror(cdp: CDPSession, backendNodeId: number | undefined): Promise<boolean> {
	if (!backendNodeId) return false;
	const d = (await cdp.send('DOM.describeNode', { backendNodeId }).catch(() => null)) as {
		node?: { attributes?: string[] };
	} | null;
	const attrs = d?.node?.attributes ?? [];
	const cls = attrs[attrs.indexOf('class') + 1] ?? '';
	return attrs.includes('class') && cls.split(/\s+/).includes('ly-fill');
}

/** Promoted layers now, each as its size and compositing reasons, for a message that says why. */
async function promotedLayers(
	cdp: CDPSession,
	layers: {
		layerId: string;
		parentLayerId?: string;
		width: number;
		height: number;
		offsetX?: number;
		offsetY?: number;
		backendNodeId?: number;
	}[]
): Promise<string[]> {
	const seen: (LayerSeen & { label: string })[] = [];
	for (const l of layers) {
		if (!l.parentLayerId) continue;
		const { compositingReasonIds = [] } = (await cdp
			.send('LayerTree.compositingReasons', { layerId: l.layerId })
			.catch(() => ({ compositingReasonIds: [] }))) as { compositingReasonIds?: string[] };
		const why = compositingReasonIds.filter((r) => !ROOT_REASONS.has(r));
		seen.push({
			box: `${l.width}×${l.height}@${l.offsetX ?? 0},${l.offsetY ?? 0}`,
			why,
			named: !!l.backendNodeId,
			mirror: why.length > 0 && (await isMirror(cdp, l.backendNodeId)),
			label: `${Math.round(l.width)}×${Math.round(l.height)} (${why.join(', ')})`
		});
	}
	// The pair rule, a snapshot that names no node included (tv-perf-rules.ts).
	return (countedLayers(seen) as typeof seen).map((l) => l.label);
}

/** TVS-37: DOM < 800 and ≤ the screen's row; promoted layers ≤ 4 and ≤ the row at every layer-tree change while it
 *  samples (a lyric row's clip-and-mirror pair is one, TVS-28a); running animations ≤ the row (the pair is one here
 *  too), and none animating anything but transform and opacity. */
export async function tvBudget(page: Page, budget: ScreenBudget = {}): Promise<string[]> {
	const out: string[] = [];
	// The counts are budgets, off until the switch and old-code deletion (#3143): measured and printed, not failed. The
	// transform-and-opacity rule is a design rule and always fails.
	const over = (msg: string) => void (BUDGETS_ON ? out.push(msg) : console.log(`tvBudget reported only: ${msg}`));
	const maxLayers = Math.min(TV_BUDGET.layers, budget.maxLayers ?? Infinity) + (budget.extra?.maxLayers ?? 0);
	const maxAnimations =
		budget.maxAnimations === undefined ? undefined : budget.maxAnimations + (budget.extra?.maxAnimations ?? 0);
	const { dom, own } = await page.evaluate(() => {
		const all = document.querySelectorAll('*').length;
		const root = document.querySelector('[data-tv-root]');
		return { dom: all, own: root ? root.querySelectorAll('*').length + 1 : all };
	});
	if (dom > TV_BUDGET.dom - 1) over(`DOM: ${dom} nodes, over ${TV_BUDGET.dom - 1}`);
	if (budget.maxDom !== undefined && own > budget.maxDom) over(`DOM: ${own} nodes, over ${budget.maxDom}`);

	const cdp = await page.context().newCDPSession(page);
	let peak: string[] = [];
	const counts: Promise<void>[] = [];
	cdp.on('LayerTree.layerTreeDidChange', ({ layers }) => {
		if (!layers) return;
		counts.push(promotedLayers(cdp, layers).then((p) => void (p.length > peak.length && (peak = p))));
	});
	// The DOM domain names a layer's node, for the wipe-pair rule above.
	await cdp.send('DOM.getDocument').catch(() => {});
	await cdp.send('LayerTree.enable');
	// One forced change so a still page reports its tree too.
	await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
	await page.waitForTimeout(budget.sampleMs ?? 500);
	await Promise.all(counts);
	await cdp.send('LayerTree.disable').catch(() => {});
	// Not detached, as `traced`'s session: a detach ends the context's offline emulation (#3512).
	if (peak.length > maxLayers)
		over(`layers: ${peak.length} promoted layers at once, over ${maxLayers}: ${peak.join('; ')}`);

	const anims = await page.evaluate(() =>
		document.getAnimations().map((a) => {
			const fx = a.effect as KeyframeEffect | null;
			const el = fx?.target as Element | null;
			const props = [
				...new Set(
					(fx?.getKeyframes() ?? []).flatMap((k) =>
						Object.keys(k).filter((p) => !['offset', 'easing', 'composite', 'computedOffset'].includes(p))
					)
				)
			];
			return {
				running: a.playState === 'running',
				mirror: !!el?.classList.contains('ly-fill'),
				props,
				who: el ? `<${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).split(' ')[0]}` : ''}>` : '?'
			};
		})
	);
	// A lyric row's clip-and-mirror pair is ONE animation, as it is one layer (TVS-28a, the ruling on #2111): its
	// `.ly-wipe` counts for both, so the `.ly-fill` mirror is not counted again.
	const running = anims.filter((a) => a.running && !a.mirror).length;
	if (maxAnimations !== undefined && running > maxAnimations)
		over(`animations: ${running} running, over ${maxAnimations}`);
	if (!BUDGETS_ON)
		console.log(
			`tvBudget reported only: DOM ${dom} (${own} in the TV root), ${peak.length} layers, ${running} animations`
		);
	for (const a of anims) {
		const bad = a.props.filter((p) => p !== 'transform' && p !== 'opacity');
		if (bad.length) out.push(`animations: ${a.who} animates ${bad.join(', ')}; only transform and opacity may move`);
	}
	return out;
}

// ── TV-71, TV-73 tvOverdraw ─────────────────────────────────────────────────────────────────────────────────────

interface TreeLayer {
	layerId: string;
	parentLayerId?: string;
	width: number;
	height: number;
	drawsContent: boolean;
	invisible?: boolean;
	backendNodeId?: number;
}

/** Whether a layer's node paints an opaque box, and its name. At full opacity, the box is opaque when its background
 *  colour is, when its background image is a gradient whose every stop is and that fills the box (repeated both ways,
 *  or drawn at the box's size from its corner: a sized `no-repeat` one leaves part bare), or when a child does the
 *  same over the whole box (#3639). The alpha is read in any colour syntax: `rgba(…, a)`, or `/ a` in `rgb()`, `oklch()`, `color()` and
 *  the rest. shortcut: a `url()` image is not counted, since its pixels' alpha can't be read from its style. */
async function opaqueNode(cdp: CDPSession, backendNodeId: number): Promise<{ opaque: boolean; label: string }> {
	const r = (await cdp.send('DOM.resolveNode', { backendNodeId }).catch(() => null)) as {
		object?: { objectId?: string };
	} | null;
	const described = async () => {
		const d = (await cdp.send('DOM.describeNode', { backendNodeId }).catch(() => null)) as {
			node?: { nodeName?: string; nodeType?: number };
		} | null;
		return { opaque: false, label: `<${d?.node?.nodeName?.toLowerCase() ?? '?'} type ${d?.node?.nodeType ?? '?'}>` };
	};
	if (!r?.object?.objectId) return described();
	const res = (await cdp
		.send('Runtime.callFunctionOn', {
			objectId: r.object.objectId,
			functionDeclaration: `function () {
			const alpha = (bg) => {
				const m = bg.match(/\\/\\s*([\\d.]+)(%?)\\s*\\)$/) ?? bg.match(/^rgba\\([^,]+,[^,]+,[^,]+,\\s*([\\d.]+)()\\)$/);
				return bg === 'transparent' ? 0 : m ? Number(m[1]) / (m[2] ? 100 : 1) : 1;
			};
			// The document's own layer paints the canvas: html's background, or body's when html's is transparent.
			if (this.nodeType === 9) {
				const html = getComputedStyle(this.documentElement);
				const body = this.body ? getComputedStyle(this.body) : html;
				const bg = alpha(html.backgroundColor) > 0 ? html.backgroundColor : body.backgroundColor;
				return { opaque: html.opacity === '1' && alpha(bg) === 1, label: '<#document>' };
			}
			// A gradient is opaque when each of its stops is: the colours, as computed, are rgb()/rgba() or color().
			const gradient = (img) => {
				if (!/^(repeating-)?(linear|radial|conic)-gradient\\(/.test(img) || img.includes('url(')) return false;
				const stops = img.match(/(rgba?|color|oklch|oklab|lab|lch|hsla?|hwb)\\([^()]*\\)/g) ?? [];
				return stops.length > 0 && stops.every((c) => alpha(c) === 1);
			};
			// The image fills the box when it repeats both ways, or when each layer is drawn the box's size at its corner.
			const fills = (s) =>
				s.backgroundRepeat.split(',').every((r) => /^\\s*repeat(\\s+repeat)?\\s*$/.test(r)) ||
				(s.backgroundSize.split(',').every((z) => /^\\s*(auto|auto auto|100%|100% 100%|cover)\\s*$/.test(z)) &&
					s.backgroundPosition.split(',').every((p) => /^\\s*0(%|px)? 0(%|px)?\\s*$/.test(p)));
			const paints = (el) => {
				const s = getComputedStyle(el);
				return (
					alpha(s.backgroundColor) === 1 ||
					(s.backgroundImage !== 'none' && gradient(s.backgroundImage) && fills(s))
				);
			};
			// A box is covered when it paints itself, or a shown child at full opacity covers all of it and is covered.
			const covered = (el, depth) => {
				if (getComputedStyle(el).opacity !== '1') return false;
				if (paints(el)) return true;
				if (depth === 0) return false;
				const r = el.getBoundingClientRect();
				return [...el.children].some((c) => {
					const b = c.getBoundingClientRect();
					const over = b.left <= r.left + 0.5 && b.top <= r.top + 0.5 && b.right >= r.right - 0.5 && b.bottom >= r.bottom - 0.5;
					return over && c.checkVisibility({ visibilityProperty: true }) && covered(c, depth - 1);
				});
			};
			const cls = typeof this.className === 'string' && this.className ? '.' + this.className.split(' ')[0] : '';
			return { opaque: covered(this, 3), label: '<' + this.localName + cls + '>' };
		}`,
			returnByValue: true
		})
		.catch((e: Error) => ({ result: { value: { opaque: false, label: `<threw ${e.message.slice(0, 80)}>` } } }))) as {
		result: { value?: { opaque: boolean; label: string } };
		exceptionDetails?: { exception?: { description?: string } };
	};
	if (res.exceptionDetails)
		return { opaque: false, label: `<threw ${res.exceptionDetails.exception?.description?.slice(0, 80)}>` };
	return res.result.value ?? described();
}

/** How long after a finish message tvOverdraw reads the layer tree: past any tree sent before the message (local CDP
 *  delivers in a few ms), and well inside the half second a seeded late layer is kept. */
const TREE_SETTLE_MS = 150;

/** The page's `__tvFinished(n)`, exposed once per page, calling the tvOverdraw run that set it last. */
const finishHooks = new WeakMap<Page, (n: number) => void>();
async function onFinished(page: Page, fn: (n: number) => void): Promise<void> {
	if (!finishHooks.has(page)) await page.exposeFunction('__tvFinished', (n: number) => finishHooks.get(page)?.(n));
	finishHooks.set(page, fn);
}

/** TV-71: at every layer-tree change while it samples, the drawn layers' area ≤ `maxViewports` full screens, and every
 *  layer over `largeLayerFraction` of the screen opaque. TV-73: an element whose animations have all finished holds
 *  no layer of its own one frame after the last one's `finish`: the tree read then, and the last tree for an element
 *  that finished before the tree was watched. The tree's sizes are CSS px, so the full screen is the viewport at any
 *  DPR. Off until #2148 (BUDGETS_ON), as tvBudget's counts. */
export async function tvOverdraw(
	page: Page,
	/** `strict`: fail with the budgets off too, for the seeded self-test. */
	o: { state: string; rate: number; sampleMs?: number; testInfo?: TestInfo; strict?: boolean }
): Promise<string[]> {
	const out: string[] = [];
	const over = (msg: string) =>
		void (BUDGETS_ON || o.strict ? out.push(msg) : console.log(`tvOverdraw reported only: ${msg}`));
	const at = `${o.state} at ${o.rate}× CPU`;
	const { maxViewports, largeLayerFraction } = TV_BUDGETS.overdraw;
	// TV-73: the layers each mark saw, by the mark's number; a mark is an element whose last animation finished.
	const atMark = new Map<number, Set<number>>();
	let last: TreeLayer[] = [];
	const layeredIn = (tree: TreeLayer[]) =>
		new Set(tree.filter((l) => l.parentLayerId && l.backendNodeId).map((l) => l.backendNodeId!));
	// The finish message and the layer trees come over different CDP sessions, with no order between them: a tree the
	// page sent before the message (the drop of a clean element's layer) can land after it. So a mark reads the tree as
	// it stands TREE_SETTLE_MS after its message, once any tree sent before it has landed. Before the first tree comes there
	// is nothing to read: such a mark is judged by the last tree.
	const settling: Promise<void>[] = [];
	await onFinished(page, (n) => {
		settling.push(
			new Promise((r) =>
				setTimeout(() => {
					if (last.length) atMark.set(n, layeredIn(last));
					r();
				}, TREE_SETTLE_MS)
			)
		);
	});
	// Each animation that finishes with none left on its element marks it once the next frame has drawn (the frame
	// after the one that ran the finish), and tells this side, which keeps the layer tree as it stands then.
	await page.evaluate(() => {
		const seen = new WeakSet<Animation>();
		let n = 0;
		const tell = (window as unknown as { __tvFinished: (n: number) => void }).__tvFinished;
		const watch = () => {
			for (const a of document.getAnimations()) {
				if (seen.has(a)) continue;
				seen.add(a);
				a.finished
					.then(() =>
						requestAnimationFrame(() =>
							requestAnimationFrame(() => {
								const el = (a.effect as KeyframeEffect | null)?.target;
								if (!el || el.getAnimations().length) return;
								el.setAttribute('data-tv-finished', '');
								el.setAttribute(`data-tv-fin-${++n}`, '');
								tell(n);
							})
						)
					)
					.catch(() => {});
			}
		};
		watch();
		(window as unknown as { __tvWatch: number }).__tvWatch = window.setInterval(watch, 100);
	});
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Emulation.setCPUThrottlingRate', { rate: o.rate });
	let peak = 0;
	// The full screen in the layer tree's CSS px: Chromium's root layer reports 0 × 0.
	const vp = page.viewportSize() ?? TV_VIEWPORT;
	const full = vp.width * vp.height;
	// Each large layer that isn't opaque, by its node (or layer, unnamed), checked once.
	const big = new Map<string, string>();
	const checked = new Set<number>();
	const checks: Promise<void>[] = [];
	cdp.on('LayerTree.layerTreeDidChange', ({ layers }) => {
		if (!layers) return;
		const tree = layers as TreeLayer[];
		last = tree;
		const drawn = tree.filter((l) => l.drawsContent && !l.invisible);
		peak = Math.max(peak, drawn.reduce((s, l) => s + l.width * l.height, 0) / full);
		for (const l of drawn) {
			if (!l.parentLayerId || (l.width * l.height) / full <= largeLayerFraction) continue;
			const box = `${Math.round(l.width)}×${Math.round(l.height)}`;
			const node = l.backendNodeId;
			if (!node) big.set(`layer ${l.layerId}`, `an unnamed ${box} layer`);
			else if (!checked.has(node)) {
				checked.add(node);
				checks.push(
					opaqueNode(cdp, node).then(
						({ opaque, label }) => void (!opaque && big.set(`node ${node}`, `${label}'s ${box} layer`))
					)
				);
			}
		}
	});
	try {
		await cdp.send('DOM.getDocument').catch(() => {});
		await cdp.send('LayerTree.enable');
		await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
		await page.waitForTimeout(o.sampleMs ?? 3_000);
		await Promise.all(checks);
		await cdp.send('LayerTree.disable').catch(() => {});
	} finally {
		await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
		await page.evaluate(() => clearInterval((window as unknown as { __tvWatch: number }).__tvWatch));
	}
	if (peak > maxViewports) over(`overdraw: ${peak.toFixed(2)} full screens of layers, over ${maxViewports}, ${at}`);
	for (const what of big.values())
		over(`overdraw: ${what} over ${largeLayerFraction * 100} % of the screen isn't opaque, ${at}`);
	// TV-73: the finished elements that owned a layer a frame after a finish, or (marked before the tree was watched)
	// still own one in the last tree.
	await onFinished(page, () => {});
	await Promise.all(settling);
	const layered = layeredIn(last);
	const { root } = (await cdp.send('DOM.getDocument', { depth: -1 })) as { root: { nodeId: number } };
	const { nodeIds } = (await cdp.send('DOM.querySelectorAll', {
		nodeId: root.nodeId,
		selector: '[data-tv-finished]'
	})) as { nodeIds: number[] };
	for (const nodeId of nodeIds) {
		const { node } = (await cdp.send('DOM.describeNode', { nodeId })) as {
			node: { backendNodeId: number; localName: string; attributes?: string[] };
		};
		const a = node.attributes ?? [];
		const marks = a.filter((x, i) => i % 2 === 0 && x.startsWith('data-tv-fin-')).map((x) => Number(x.slice(12)));
		const late = marks.some((m) => atMark.get(m)?.has(node.backendNodeId));
		if (!late && !marks.every((m) => !atMark.has(m) && layered.has(node.backendNodeId))) continue;
		const cls = a.includes('class') ? `.${(a[a.indexOf('class') + 1] ?? '').split(/\s+/)[0]}` : '';
		over(`layers: <${node.localName}${cls}> holds a layer a frame after its animation finished, ${at}`);
	}
	o.testInfo?.annotations.push({
		type: TV_METRICS,
		// `finishesRead`: the finishes TV-73 read the tree for, so a clean run shows the read had something to judge.
		description: JSON.stringify({
			leg: 'overdraw',
			state: o.state,
			rate: o.rate,
			peakViewports: +peak.toFixed(2),
			finishesRead: atMark.size
		})
	});
	return out;
}

// ── Tracing, shared by tvPerf and tvDamage ──────────────────────────────────────────────────────────────────────

interface StackFrame {
	url: string;
	lineNumber: number;
	columnNumber: number;
}

export interface TraceEvent {
	name: string;
	cat: string;
	ph: string;
	ts: number;
	dur?: number;
	pid: number;
	tid: number;
	args?: { data?: Record<string, unknown> } & Record<string, unknown>;
}

/** Throttles the CPU by `rate`, records a Chrome trace of `categories` while `during` runs, and returns it. */
export async function traced(
	page: Page,
	rate: number,
	categories: string[],
	during: () => Promise<void>
): Promise<TraceEvent[]> {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Emulation.setCPUThrottlingRate', { rate });
	const events: TraceEvent[] = [];
	cdp.on('Tracing.dataCollected', ({ value }) => events.push(...(value as unknown as TraceEvent[])));
	const done = new Promise<void>((r) => cdp.once('Tracing.tracingComplete', () => r()));
	await cdp.send('Tracing.start', { traceConfig: { includedCategories: categories }, transferMode: 'ReportEvents' });
	try {
		await during();
	} finally {
		await cdp.send('Tracing.end');
		await done;
		await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
		// Not detached: detaching a second CDP session ends the context's offline emulation (`setOffline`), so an
		// offline TV (T-16, Reconnecting) came back online right after its trace (#3512). It closes with the context.
	}
	return events;
}

/** The renderer main thread's events: the thread named `CrRendererMain`, else every event (a trace without names). */
export function mainThread(events: TraceEvent[]): TraceEvent[] {
	const named = events.find((e) => e.name === 'thread_name' && e.args?.name === 'CrRendererMain');
	if (named) return events.filter((e) => e.pid === named.pid && e.tid === named.tid);
	return events;
}

const quantile = (xs: number[], q: number) => {
	if (!xs.length) return NaN;
	const s = [...xs].sort((a, b) => a - b);
	return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]!;
};

// ── TVS-38 tvPerf ───────────────────────────────────────────────────────────────────────────────────────────────

/** The annotation tvPerf and tvDamage leave on the test, read by `scripts/tv-perf-report.mjs`. */
export const TV_METRICS = 'tv-perf metrics';
/** The frame-time chart's bucket edges, ms: ≤ 1, 1.5, 2 and 3 frames at 60 Hz, then over. */
const GAP_EDGES = [17, 25, 34, 50] as const;

/** How long a trace runs before tvPerf starts counting, ms. */
const SETTLE_MS = 500;
/** The trace events a page's script runs in: a Layout inside one is the script forcing it. */
const SCRIPT_EVENTS = new Set(['FunctionCall', 'EvaluateScript', 'TimerFire', 'EventDispatch', 'v8.callFunction']);

export interface PerfOptions {
	seconds: number;
	rate: number;
	/** For the artifacts and the messages. */
	state: string;
	/** Attach `trace.json` and `frames.json` here when anything fails. */
	testInfo?: TestInfo;
	/** D-48 `TvExtraDef.budget.frameMsP95`: with an extra on, the 95th-percentile frame gap stays at or under this. */
	frameMsP95?: number;
	/** T-04-AT-10: fail a forced reflow too. shortcut: T-04 only, until each screen's §8 row is checked for it. */
	forcedReflow?: boolean;
	/** Started the moment the window opens (after the settle) and awaited before it closes: a change to time from there. */
	during?: () => Promise<unknown>;
}

/** TVS-38: over `seconds` at `rate`× CPU, 0 long tasks, 0 frame gaps over 50 ms, median ≥ 60 fps and p5 ≥ 55 fps,
 *  and no Layout or style recalc inside a FireAnimationFrame. A gap is over 50 to the whole ms, and a host pause (a
 *  long task with under 5 ms of traced work) is noted, not failed (tv-perf-rules.ts). On failure, `trace.json` and `frames.json` are
 *  attached. shortcut: frame times come from a harness rAF tap until `$lib/tv/frame.ts` (TV-29) exposes its own. */
export async function tvPerf(page: Page, o: PerfOptions): Promise<string[]> {
	await page.evaluate(() => {
		const w = window as unknown as { __tvFrames: number[]; __tvLong: { start: number; ms: number; who: string }[] };
		w.__tvFrames = [];
		w.__tvLong = [];
		new PerformanceObserver((l) => {
			for (const e of l.getEntries())
				w.__tvLong.push({
					start: e.startTime,
					ms: e.duration,
					who: (e as PerformanceEntry & { attribution?: { name: string }[] }).attribution?.[0]?.name ?? ''
				});
		}).observe({ type: 'longtask' });
		const tap = (t: number) => {
			w.__tvFrames.push(t);
			requestAnimationFrame(tap);
		};
		requestAnimationFrame(tap);
	});
	let anchorMs = 0;
	// The stack category gives a forced Layout its JS stack, so the line names where each one was read.
	const cats = ['devtools.timeline', ...(o.forcedReflow ? ['disabled-by-default-devtools.timeline.stack'] : [])];
	const events = await traced(page, o.rate, cats, async () => {
		// Starting the trace and the throttle costs the page a task or two: count from after they settle.
		await page.waitForTimeout(SETTLE_MS);
		// The reset also stamps the trace (`TimeStamp`), so a long task's page time maps onto the trace's clock.
		anchorMs = await page.evaluate(() => {
			const w = window as unknown as { __tvFrames: number[]; __tvLong: unknown[] };
			w.__tvFrames.length = 0;
			w.__tvLong.length = 0;
			console.timeStamp('tv:perf');
			return performance.now();
		});
		await Promise.all([page.waitForTimeout(o.seconds * 1000), o.during?.()]);
	});
	const { frames, long } = await page.evaluate(() => {
		const w = window as unknown as { __tvFrames: number[]; __tvLong: { start: number; ms: number; who: string }[] };
		return { frames: w.__tvFrames.slice(), long: w.__tvLong.slice() };
	});
	const gaps = frames.slice(1).map((t, i) => t - frames[i]!);
	const fps = gaps.map((g) => 1000 / g);
	const median = quantile(fps, 0.5);
	const p5 = quantile(fps, 0.05);
	const out: string[] = [];
	const at = `${o.state} at ${o.rate}× CPU`;
	const main = mainThread(events);
	// The ruling on #3012 (tv-perf-rules.ts): a long task with under `hostPauseWorkMs` of traced work is the host
	// pausing the page. It is reported (a note on the test, and the log) and does not fail, nor does a gap inside it.
	const stamp = main.find((e) => e.name === 'TimeStamp' && e.args?.data?.message === 'tv:perf');
	const { real, pauses } = splitLongTasks(
		long,
		main,
		stamp ? { ts: stamp.ts, ms: anchorMs } : null,
		TV_BUDGET.longTaskMs,
		TV_BUDGET.hostPauseWorkMs
	);
	for (const t of real)
		out.push(`long task: ${Math.round(t.ms)} ms at ${Math.round(t.start)} ms${t.who ? ` (${t.who})` : ''}, ${at}`);
	for (const p of pauses) {
		const note = `host pause: ${Math.round(p.ms)} ms at ${Math.round(p.start)} ms, ${p.workMs.toFixed(1)} ms of traced work, ${at}`;
		console.log(`tvPerf: ${note}`);
		o.testInfo?.annotations.push({ type: 'tv-perf host pause', description: note });
	}
	const slow = slowGaps(frames, TV_BUDGET.frameGapMs, pauses).gaps;
	if (slow.length)
		out.push(
			`frames: ${slow.length} gaps over ${TV_BUDGET.frameGapMs} ms (worst ${Math.round(Math.max(...slow))} ms), ${at}`
		);
	if (!(median >= TV_BUDGET.medianFps - 0.5))
		out.push(`fps: median ${median.toFixed(1)}, under ${TV_BUDGET.medianFps}, ${at}`);
	if (!(p5 >= TV_BUDGET.p5Fps)) out.push(`fps: p5 ${p5.toFixed(1)}, under ${TV_BUDGET.p5Fps}, ${at}`);
	// The frame gap at p95, with a frame's own rAF jitter (a 60 Hz frame reads 16.7 ms) allowed for.
	const p95 = quantile(gaps, 0.95);
	if (o.frameMsP95 !== undefined && !(p95 <= o.frameMsP95 + 1))
		out.push(`frames: p95 ${p95.toFixed(1)} ms, over the extra's ${o.frameMsP95} ms, ${at}`);
	// Layout in rAF: a Layout or UpdateLayoutTree that starts inside a FireAnimationFrame on the same thread.
	const fires = main.filter((e) => e.name === 'FireAnimationFrame' && e.dur);
	const nested = main.filter(
		(e) =>
			(e.name === 'Layout' || e.name === 'UpdateLayoutTree') && fires.some((f) => e.ts >= f.ts && e.ts < f.ts + f.dur!)
	);
	if (nested.length)
		out.push(`layout in rAF: ${nested.length} Layout/UpdateLayoutTree inside requestAnimationFrame, ${at}`);
	// A forced reflow (T-04-AT-10): a Layout inside a script task, a script reading layout it dirtied. Those inside a
	// rAF are counted above.
	const scripts = main.filter((e) => SCRIPT_EVENTS.has(e.name) && e.dur);
	const forced = main.filter(
		(e) => e.name === 'Layout' && !nested.includes(e) && scripts.some((s) => e.ts >= s.ts && e.ts < s.ts + s.dur!)
	);
	if (o.forcedReflow && forced.length) {
		// Each one's top JS frame, `url:line:col`, counted: a known-red mark can then match the code that read layout.
		const tops = new Map<string, number>();
		for (const e of forced) {
			const f = (e.args?.beginData as { stackTrace?: StackFrame[] } | undefined)?.stackTrace?.[0];
			const k = f ? `${f.url}:${f.lineNumber}:${f.columnNumber}` : 'no stack';
			tops.set(k, (tops.get(k) ?? 0) + 1);
		}
		const from = [...tops].map(([k, n]) => (n > 1 ? `${k} ×${n}` : k)).join(', ');
		out.push(`forced reflow: ${forced.length} Layout inside a script task (from ${from}), ${at}`);
	}
	// ENC-TVP-013: the numbers behind the verdict, pass or fail, for the report and its delta against main.
	o.testInfo?.annotations.push({
		type: TV_METRICS,
		description: JSON.stringify({
			leg: 'perf',
			state: o.state,
			rate: o.rate,
			medianFps: +median.toFixed(1),
			p5Fps: +p5.toFixed(1),
			p95GapMs: +p95.toFixed(1),
			worstGapMs: Math.round(Math.max(0, ...gaps)),
			gapsOver: slow.length,
			longTasks: real.length,
			gapBuckets: GAP_EDGES.map((e, i) => gaps.filter((g) => g > (GAP_EDGES[i - 1] ?? 0) && g <= e).length).concat(
				gaps.filter((g) => g > GAP_EDGES.at(-1)!).length
			)
		})
	});
	if (out.length && o.testInfo) {
		await o.testInfo.attach(`trace-${o.state}-${o.rate}x.json`, {
			body: JSON.stringify({ traceEvents: events }),
			contentType: 'application/json'
		});
		await o.testInfo.attach(`frames-${o.state}-${o.rate}x.json`, {
			body: JSON.stringify({ frames, gaps, medianFps: median, p5Fps: p5, longTasks: long }, null, 1),
			contentType: 'application/json'
		});
	}
	return out;
}

// ── TVS-38a tvDamage ────────────────────────────────────────────────────────────────────────────────────────────

/** T-04's `ly:line` marks for tvDamage: at every row swap of the lyric stack (a row in or out, or a row's role moving
 *  up), in the swap's task, and at every lit-row handover: a wipe made on a row, as a two-row line's second row takes
 *  over, or dropped, as a row's last word ends before the next line comes (#3560); and as a row's glide to its new
 *  place ends (#3678). */
export const markLines = (page: Page) =>
	page.evaluate(() => {
		const stack = document.querySelector('[data-screen="T-04"] .lyrics')!;
		new MutationObserver((records) => {
			if (records.some((r) => r.type === 'childList' || r.attributeName === 'data-role')) performance.mark('ly:line');
		}).observe(stack, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-role'] });
		const animate = Element.prototype.animate;
		Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
			if (this.matches('.ly-wipe')) performance.mark('ly:line');
			const made = animate.apply(this, args);
			// A row's glide to its new place ends the change (#3678): its layer goes and the stack lays out and paints once.
			if (this.matches('.ly'))
				made.finished.then(
					() => performance.mark('ly:line'),
					() => {}
				);
			return made;
		};
		const cancel = Animation.prototype.cancel;
		Animation.prototype.cancel = function (this: Animation) {
			const on = this.effect instanceof KeyframeEffect ? this.effect.target : null;
			if (on?.matches('.ly-wipe')) performance.mark('ly:line');
			return cancel.call(this);
		};
	});

/** `[data-damage-exempt]` kinds and their paint rate caps per second (TV-74); undefined is unlimited. */
const EXEMPT_CAP: Record<string, number | undefined> = {
	beat: undefined,
	time: TV_BUDGETS.damage.timePaintsPerSec,
	'instrumental-time': TV_BUDGETS.damage.timePaintsPerSec,
	'cheer-lane': undefined
};

export type DamageOptions = PerfOptions;
/** What is left out at each end of a damage trace, µs (see `steady`). */
const EDGE_US = 300_000;

/** A painted node, as the page has it after the trace: its page box, a name, and the `[data-damage-exempt]` box it
 *  sits in (its index and kind, or -1). */
interface Painted {
	box: number;
	kind: string;
	name: string;
	x: number;
	y: number;
	w: number;
	h: number;
}

/** The paints that name a layer that repainted. Chrome wraps every repaint in the document's own `Paint` event, so
 *  that one is left out when it wraps another. Any other layer's event is kept, wrapping or not: it can be that layer's
 *  own repaint. shortcut: the document's own content repainting in a frame with a nested repaint is not seen (T-04
 *  has none: its content is in positioned layers). */
export const ownPaints = (paints: TraceEvent[]) =>
	paints.filter(
		(e) =>
			e.args?.data?.nodeName !== '#document' ||
			!paints.some((f) => f !== e && f.ts >= e.ts && f.ts < e.ts + (e.dur ?? 0))
	);

/** Resolves each painted node (a Paint event's `nodeId` is its backend node id) in the page; null once removed. */
async function paintedNodes(page: Page, ids: number[]): Promise<Map<number, Painted | null>> {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('DOM.getDocument');
	const out = new Map<number, Painted | null>();
	for (const backendNodeId of ids) {
		const { object } = (await cdp.send('DOM.resolveNode', { backendNodeId }).catch(() => ({ object: null }))) as {
			object: { objectId?: string } | null;
		};
		if (!object?.objectId) {
			out.set(backendNodeId, null);
			continue;
		}
		const { result } = await cdp.send('Runtime.callFunctionOn', {
			objectId: object.objectId,
			returnByValue: true,
			functionDeclaration: `function () {
				const el = this.nodeType === 1 ? this : this.documentElement || this.parentElement;
				const all = [...document.querySelectorAll('[data-damage-exempt]')];
				const box = all.findIndex((b) => b.contains(el));
				const r = el.getBoundingClientRect();
				const cls = typeof el.className === 'string' && el.className ? '.' + el.className.split(' ')[0] : '';
				return { box, kind: box < 0 ? '' : all[box].getAttribute('data-damage-exempt'), x: r.x, y: r.y, w: r.width,
					h: r.height, name: this.nodeType === 9 ? '#document' : '<' + el.tagName.toLowerCase() + cls + '>' };
			}`
		});
		out.set(backendNodeId, (result.value as Painted | undefined) ?? null);
	}
	await cdp.detach().catch(() => {});
	return out;
}

/** TVS-38a: over `seconds` of steady state at `rate`× CPU, every paint between `ly:line` marks falls in a
 *  `[data-damage-exempt]` box (each within its rate cap), and no Layout, UpdateLayoutTree or style recalc runs more
 *  than one frame from a line change. Writes the damage per frame (px², by painted node) to `damage.json`.
 *  A Paint event's `layerId` is 0 and its clip is the cull rect, not the damage, so a paint is placed by the node
 *  it names, at that node's page box after the trace. shortcut: an exempt box must be its own paint layer
 *  (positioned) or its paints name an ancestor; RasterTask tiles are not mapped to rects. */
export async function tvDamage(page: Page, o: DamageOptions): Promise<string[]> {
	const events = await traced(
		page,
		o.rate,
		['devtools.timeline', 'disabled-by-default-devtools.timeline.invalidationTracking', 'blink.user_timing'],
		() => page.waitForTimeout(o.seconds * 1000)
	);
	const main = mainThread(events);
	const lines = events.filter((e) => e.name === 'ly:line' && e.cat.includes('user_timing')).map((e) => e.ts);
	const draws = main
		.filter((e) => e.name === 'FireAnimationFrame' || e.name === 'BeginMainThreadFrame')
		.map((e) => e.ts);
	const frameUs = Math.max(
		16_667,
		quantile(
			draws
				.slice(1)
				.map((t, i) => t - draws[i]!)
				.filter((g) => g > 0),
			0.5
		) || 16_667
	);
	// "Within 1 frame of a line change": the frame that renders it (which, throttled, can start most of a frame after
	// the mark) and the one after it.
	const nearLine = (ts: number) => lines.some((l) => ts >= l - frameUs && ts <= l + frameUs * 2.5);
	// Timed events only: metadata (`ph: 'M'`) carries ts 0.
	const timed = main.filter((e) => e.ph !== 'M' && e.ts > 0).map((e) => e.ts);
	const start = Math.min(...timed);
	const end = Math.max(...timed);
	// The steady window: starting the trace and the throttle, and ending them, each restyle the page once.
	const steady = main.filter((e) => e.ts > start + EDGE_US && e.ts < end - EDGE_US);
	const out: string[] = [];
	const at = `${o.state} at ${o.rate}× CPU`;
	const perBox = new Map<number, { kind: string; n: number }>();
	const atLine = new Map<string, { name: string; n: number }>();
	const damage: { frame: number; layer: string; px2: number }[] = [];
	const paints = ownPaints(steady.filter((x) => x.name === 'Paint'));
	const nodes = await paintedNodes(page, [...new Set(paints.map((e) => Number(e.args?.data?.nodeId)))]);
	for (const e of paints) {
		const p = nodes.get(Number(e.args?.data?.nodeId));
		const frame = Math.floor((e.ts - start) / frameUs);
		damage.push({
			frame,
			layer: p?.name ?? String(e.args?.data?.nodeName ?? '?'),
			px2: p ? Math.round(p.w * p.h) : 0
		});
		if (nearLine(e.ts)) {
			// T-04-AT-19: a line change paints each node it changes once (an exempt box's tick aside).
			if (p && p.box >= 0) continue;
			const line = lines.findIndex((l) => e.ts >= l - frameUs && e.ts <= l + frameUs * 2.5);
			const k = `${line} ${e.args?.data?.nodeId}`;
			const was = atLine.get(k);
			atLine.set(k, { name: was?.name ?? p?.name ?? String(e.args?.data?.nodeName ?? '?'), n: (was?.n ?? 0) + 1 });
			continue;
		}
		if (!p || p.box < 0) {
			const where = !p
				? `${e.args?.data?.nodeName ?? '?'}, since removed`
				: p.w || p.h
					? `${p.name} ${Math.round(p.w)} × ${Math.round(p.h)} at ${Math.round(p.x)},${Math.round(p.y)}`
					: `${p.name}, not rendered after the trace`;
			out.push(`paint outside the exempt boxes between lines: ${where}, ${at}`);
			continue;
		}
		const seen = perBox.get(p.box) ?? { kind: p.kind, n: 0 };
		perBox.set(p.box, { ...seen, n: seen.n + 1 });
	}
	for (const { name, n } of atLine.values())
		if (n > 1) out.push(`painted more than once at a line change: ${name} ×${n}, ${at}`);
	for (const { kind, n } of perBox.values()) {
		const cap = EXEMPT_CAP[kind];
		if (cap !== undefined && n / o.seconds > cap + 0.5)
			out.push(`exempt box [data-damage-exempt=${kind}] painted ${(n / o.seconds).toFixed(1)}/s, over ${cap}/s, ${at}`);
	}
	// A main frame restyles every running animation ("Animation" invalidations), composited or not, whenever the page's
	// rAF loop asks for frames: that recalc is the animations ticking, not the page restyling, so it is not counted.
	const work = steady.filter((e) => ['Layout', 'UpdateLayoutTree', 'RecalculateStyles'].includes(e.name));
	const why = steady.filter((e) => e.name.endsWith('InvalidationTracking'));
	// Chrome emits a style pass's invalidations inside the pass's own span (#4488), so a pass's causes run from the end
	// of the pass before it to its own end. shortcut: the layout invalidations a style pass emits for the Layout after it
	// are counted as the style pass's, so a Layout's own causes can read "none traced"; split them by event if a layout
	// report ever needs its causes named.
	const endOf = (e: TraceEvent | undefined) => (e ? e.ts + (e.dur ?? 0) : -Infinity);
	const causesOf = (i: number) => why.filter((w) => w.ts > endOf(work[i - 1]) && w.ts <= endOf(work[i]));
	const ticking = (i: number) =>
		work[i]!.name !== 'Layout' &&
		causesOf(i).length > 0 &&
		causesOf(i).every((w) => w.args?.data?.reason === 'Animation');
	// TV-74 lets a time box repaint once a second, and its tick rewrites one text node (#3560): that text's layout is
	// allowed at the same rate: its style pass, and the Layout that comes next with no cause of its own.
	const texts = why.filter((w) => w.args?.data?.reason === 'Text changed');
	const textAt = await paintedNodes(page, [...new Set(texts.map((w) => Number(w.args?.data?.nodeId)))]);
	const inTime = (w: TraceEvent) => /time$/.test(textAt.get(Number(w.args?.data?.nodeId))?.kind ?? '');
	const timeTick = (i: number) =>
		causesOf(i).some((w) => w.args?.data?.reason === 'Text changed' && inTime(w)) &&
		causesOf(i).every(
			(w) => w.args?.data?.reason === 'Animation' || (w.args?.data?.reason === 'Text changed' && inTime(w))
		);
	const ofTick = (i: number) =>
		timeTick(i) || (i > 0 && work[i]!.name === 'Layout' && timeTick(i - 1) && causesOf(i).length === 0);
	const textTicks = texts.filter(inTime).length;
	if (textTicks / o.seconds > TV_BUDGETS.damage.timePaintsPerSec + 0.5)
		out.push(`time box text laid out ${(textTicks / o.seconds).toFixed(1)}/s, over once a second, ${at}`);
	const counted = work.map((e, i) => ({ e, i })).filter(({ e, i }) => !nearLine(e.ts) && !ticking(i) && !ofTick(i));
	const away = (ts: number) =>
		lines.length ? `${Math.round(Math.min(...lines.map((l) => Math.abs(ts - l))) / 1000)} ms` : 'no line';
	// #4488: a counted pass as the trace has it: how much it touched (a style pass's elements, a Layout's dirty
	// objects), and the main-thread events from a frame before it to its end, so a pass with no cause still says
	// what ran it.
	const pass = (e: TraceEvent) => {
		const size =
			e.name === 'Layout'
				? (e.args?.beginData as { dirtyObjects?: number } | undefined)?.dirtyObjects
				: e.args?.elementCount;
		const near: string[] = [];
		// The frame markers (`AnimationFrame…`) and the style resolver's own steps are left out: they say nothing of a cause.
		const around = main.filter(
			(x) =>
				x !== e &&
				x.ph !== 'M' &&
				x.ts >= e.ts - frameUs &&
				x.ts <= endOf(e) &&
				!/^(StyleResolver|ProfileChunk|AnimationFrame)|InvalidationTracking$/.test(x.name)
		);
		for (const x of around.sort((a, b) => a.ts - b.ts)) {
			const d = x.args?.data;
			const what = `${x.name}${d?.functionName ? `:${d.functionName}` : ''}${d?.nodeName ? `:${String(d.nodeName).replace(/ svelte-\w+/g, '')}` : ''}@${Math.round((x.ts - e.ts) / 1000)}`;
			if (near.at(-1) !== what) near.push(what);
		}
		return `${e.name} ${size ?? '?'} ${e.name === 'Layout' ? 'dirty' : 'elements'} [${near.slice(-12).join(' ')}]`;
	};
	// A layout and a style recalc are reported apart, each with every cause: a node and the reason Chrome gives, most
	// often first, so a known-red pattern can name exactly the causes it covers.
	for (const [what, layout] of [
		['layout', true],
		['style recalc', false]
	] as const) {
		const these = counted.filter(({ e }) => (e.name === 'Layout') === layout);
		if (!these.length) continue;
		const tally = new Map<string, number>();
		for (const { i } of these)
			for (const w of causesOf(i)) {
				const node = String(w.args?.data?.nodeName ?? '?').replace(/ svelte-\w+/g, '');
				const k = `${node} ${w.args?.data?.reason ?? ''}`.trim();
				tally.set(k, (tally.get(k) ?? 0) + 1);
			}
		const causes = [...tally].sort((a, b) => b[1] - a[1]);
		out.push(
			`${what} between lines: ${these.length} (from the nearest line: ${these
				.slice(0, 5)
				.map(({ e }) => away(e.ts))
				.join(', ')}; causes: ${causes.map(([k, n]) => `${k} ×${n}`).join(', ') || 'none traced'}; passes: ${these
				.slice(0, 5)
				.map(({ e }) => pass(e))
				.join('; ')}), ${at}`
		);
	}
	// ENC-TVP-013: the largest frames' damage, by layer, for the report.
	const perFrame = new Map<number, Map<string, number>>();
	for (const d of damage) {
		const layers = perFrame.get(d.frame) ?? new Map<string, number>();
		layers.set(d.layer, (layers.get(d.layer) ?? 0) + d.px2);
		perFrame.set(d.frame, layers);
	}
	const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
	o.testInfo?.annotations.push({
		type: TV_METRICS,
		description: JSON.stringify({
			leg: 'damage',
			state: o.state,
			rate: o.rate,
			paintsOutside: out.filter((l) => l.startsWith('paint outside')).length,
			frames: [...perFrame]
				.sort((a, b) => sum(b[1]) - sum(a[1]))
				.slice(0, 5)
				.map(([frame, layers]) => ({
					frame,
					px2: sum(layers),
					layers: [...layers].sort((a, b) => b[1] - a[1]).map(([layer, px2]) => ({ layer, px2 }))
				}))
		})
	});
	if (o.testInfo)
		await o.testInfo.attach(`damage-${o.state}-${o.rate}x.json`, {
			body: JSON.stringify(damage),
			contentType: 'application/json'
		});
	return out;
}

// ── TV-75, TV-76 paintGuards ────────────────────────────────────────────────────────────────────────────────────

/** TV-75, TV-76, DL-BLD-45: no element with both a text stroke and a text shadow, and none transitioning `all` or
 *  anything but transform and opacity. */
export async function paintGuards(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const out: string[] = [];
		const name = (el: Element) =>
			`<${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${el.className && typeof el.className === 'string' ? `.${el.className.split(' ')[0]}` : ''}>`;
		for (const el of document.querySelectorAll('*')) {
			const cs = getComputedStyle(el);
			const stroke = cs.getPropertyValue('-webkit-text-stroke-width');
			if (stroke && stroke !== '0px' && cs.textShadow !== 'none')
				out.push(`TV-75: ${name(el)} has a text stroke (${stroke}) and a text shadow`);
			const dur = cs.transitionDuration.split(',').map((d) => parseFloat(d));
			const props = cs.transitionProperty.split(',').map((p) => p.trim());
			props.forEach((p, i) => {
				const d = dur[i % dur.length] ?? 0;
				if (!d) return;
				if (p === 'all') out.push(`TV-76: ${name(el)} transitions all`);
				else if (p !== 'transform' && p !== 'opacity' && p !== 'none') out.push(`TV-76: ${name(el)} transitions ${p}`);
			});
		}
		return out;
	});
}
