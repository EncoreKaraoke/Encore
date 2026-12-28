/*
 * P10 — SCALING & LEGIBILITY. Measured pixels, never declarations:
 *   1. TV type at 720p/1080p/1440p/2160p — does it scale UP as well as down, or pin at a clamp max?
 *   2. Every transient/error overlay's scrollWidth vs viewport width (right-edge clipping).
 *   3. Each TV type token's resolved px, recorded per panel size.
 *   4. Remote at 320px — horizontal scroll, and every control whose box is under the touch floor.
 *   5. The phone's page column (`SEL.phonePage`) width vs viewport at 1024/1280/1440/2400 (a capped grid leaving a void).
 *      It always reads zero now: the new phone's column fills the screen, so no void is left beside it.
 *   6. Contrast from COMPUTED colours against WCAG AA (4.5:1; 3:1 for large text).
 *
 * WHAT IS ASSERTED. Three of the measurements carry a threshold that is objective and already
 * written down — the type scale must GROW with the panel (item 1's own question), nothing may be clipped past
 * the right edge, and `docs/E2E.md` states the probe proves "measured contrast clears WCAG AA on real computed
 * colours" — so those are assertions here. The two that carry no verdict anywhere are the 44px touch floor
 * (`measured-design-register.ts` holds a QUARANTINE of controls that already measure under it,
 * so a bare "none under 44px" would be a claim this repo has not made) and the capped-shell void (no threshold
 * exists for how much empty surface is too much). Both are still MEASURED, and attached to the report, because a
 * measurement nobody reads is a measurement lost — but neither is asserted, because
 * inventing a threshold would be a silent new claim.
 *
 * Overscan — "anything important inside the 5% region a real television crops" — is NOT measured here (the new TV's
 * safe frame has its own gate, `measured-tv-safe-area`).
 */
import { test, expect, type World } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome, queueReady, readySong, returnHomeFromBrowse } from '../../world/actors';
import type { Page, TestInfo } from '@playwright/test';

// The TV half reads the new TV (`/tv?ui=next`) on T-04; the remote half is the phone's.

/** deviceScaleFactor stays 1 (the project default): the downscale is the VIEWPORT itself, so a measured px is a
 *  real px. Every size carries its reason. */
const TV_SIZES = [
	{ label: '720p', w: 1280, h: 720 }, // the smallest panel the product ships onto — the type floor's own case
	{ label: '1080p', w: 1920, h: 1080 }, // the reference the vh-relative scale is tuned at
	{ label: '1440p', w: 2560, h: 1440 },
	{ label: '2160p', w: 3840, h: 2160 } // does it scale UP, or pin at a clamp max?
];

const REMOTE_SIZES = [
	{ label: '320w', w: 320, h: 568 }, // smallest phone
	{ label: '390w', w: 390, h: 844 }, // iPhone 14
	{ label: '430w', w: 430, h: 932 }, // iPhone 14 Pro Max
	{ label: '1024w', w: 1024, h: 800 },
	{ label: '1280w', w: 1280, h: 800 },
	{ label: '1440w', w: 1440, h: 900 },
	{ label: '2400w', w: 2400, h: 1200 }
];

/** The new TV's type ladder (`/tv?ui=next`), every token resolved: rem at the 960 x 540 design size, and the root's
 *  rem is the panel's own (`min(100vw / 60, 100vh / 33.75)`, TV-02). */
const TV_TOKENS = [
	'--enc-font-size-tv960-sign',
	'--enc-font-size-tv960-lyric',
	'--enc-font-size-tv960-lyric-dim',
	'--enc-font-size-tv960-heading',
	'--enc-font-size-tv960-name',
	'--enc-font-size-tv960-body',
	'--enc-font-size-tv960-secondary'
];
const LYRIC = '--enc-font-size-tv960-lyric';
/** T-04, the playing screen these measure. */
const STAGE = 'main.scene[data-screen="T-04"] .t04';

/** WCAG AA: 4.5:1 for body text, 3:1 for large text (>=24px, or >=18.66px at weight 700+). */
const AA_NORMAL = 4.5;
const AA_LARGE = 3;
const LARGE_PX = 24;
const LARGE_BOLD_PX = 18.66;
/** The touch floor the measured-design gate reads out of `--enc-size-tap-min`. MEASURED here, never asserted — see the header. */
const TAP_FLOOR_PX = 44;

interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
	right: number;
	bottom: number;
}
interface TokenReading {
	raw: string;
	resolvedPx: number;
}
interface ColourReading {
	fg: string;
	bg: string;
	fontSizePx: number;
	fontWeight: string;
	text: string;
}
interface ContrastReading extends ColourReading {
	ratio: number | null;
	largeText: boolean;
	passAA: boolean | null;
}

function parseRgb(s: string | null | undefined): { r: number; g: number; b: number } | null {
	const m = /rgba?\(([^)]+)\)/i.exec(String(s ?? ''));
	if (!m) return null;
	const parts = m[1].split(',').map((x) => parseFloat(x.trim()));
	return { r: parts[0], g: parts[1], b: parts[2] };
}
function relLum({ r, g, b }: { r: number; g: number; b: number }): number {
	const f = (v: number) => {
		const s = v / 255;
		return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
	};
	return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrastRatio(fg: string, bg: string): number | null {
	const a = parseRgb(fg);
	const b = parseRgb(bg);
	if (!a || !b) return null;
	const [hi, lo] = relLum(a) >= relLum(b) ? [relLum(a), relLum(b)] : [relLum(b), relLum(a)];
	return (hi + 0.05) / (lo + 0.05);
}
/** The verdict half, out of the page: the WCAG AA rule applied to the captured colours. */
function gradeContrast(pairs: Record<string, ColourReading>): Record<string, ContrastReading> {
	const out: Record<string, ContrastReading> = {};
	for (const [sel, info] of Object.entries(pairs)) {
		const ratio = contrastRatio(info.fg, info.bg);
		const largeText =
			info.fontSizePx >= LARGE_PX || (info.fontSizePx >= LARGE_BOLD_PX && parseInt(info.fontWeight) >= 700);
		out[sel] = {
			...info,
			ratio,
			largeText,
			passAA: ratio === null ? null : ratio >= (largeText ? AA_LARGE : AA_NORMAL)
		};
	}
	return out;
}
function failedAA(report: Record<string, ContrastReading>): string[] {
	return Object.entries(report)
		.filter(([, r]) => r.passAA === false)
		.map(
			([sel, r]) =>
				`${sel} ${r.ratio?.toFixed(2)}:1 (${r.largeText ? 'large' : 'normal'}, ${r.fontSizePx}px ${r.fontWeight}) fg=${r.fg} bg=${r.bg} ${JSON.stringify(r.text)}`
		);
}

/**
 * COMPUTED colours, and the background RESOLVED by walking ancestors for the first non-transparent one — a
 * foreground over a transparent parent is measured against whatever actually paints behind it, which is the
 * whole point of measuring rather than reading declarations.
 *
 * The targets are literal descendant selectors. They have no entry in the
 * selector contract, and inventing one from a spec would put a hook outside the contract; they are SEL gaps
 * left visible rather than papered over.
 */
async function readColours(page: Page, targets: [string, string][]): Promise<Record<string, ColourReading>> {
	return page.evaluate((targets) => {
		const out: Record<string, ColourReading> = {};
		for (const [selFg, selBg] of targets) {
			const fg = document.querySelector(selFg);
			if (!fg) continue; // a surface that is not on stage is not a finding
			const csFg = getComputedStyle(fg);
			let bgEl: Element | null = document.querySelector(selBg) ?? fg;
			let bgColor = 'rgba(0,0,0,0)';
			while (bgEl && bgEl !== document.documentElement) {
				const c = getComputedStyle(bgEl).backgroundColor;
				if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') {
					bgColor = c;
					break;
				}
				bgEl = bgEl.parentElement;
			}
			// The new TV paints its backdrop on a sibling layer under the scene, so that is what is behind its text.
			const backdrop = document.querySelector('[data-tv-root] .backdrop');
			if (bgColor === 'rgba(0,0,0,0)' && backdrop) bgColor = getComputedStyle(backdrop).backgroundColor;
			if (bgColor === 'rgba(0,0,0,0)') bgColor = getComputedStyle(document.body).backgroundColor;
			out[selFg] = {
				fg: csFg.color,
				bg: bgColor,
				fontSizePx: parseFloat(csFg.fontSize),
				fontWeight: csFg.fontWeight,
				text: fg.textContent?.trim().slice(0, 60) ?? ''
			};
		}
		return out;
	}, targets);
}

interface TvReading {
	label: string;
	viewport: { w: number; h: number; docScrollW: number; docClientW: number };
	rootFontPx: number;
	tokens: Record<string, TokenReading>;
	screen: string;
	/** Every transient/error overlay that is on stage, with its own overflow and clipping. */
	overlays: Record<
		string,
		{
			rect: Rect;
			scrollWidth: number;
			clientWidth: number;
			overflowsSelf: boolean;
			clippedRight: boolean;
			clippedLeft: boolean;
		} | null
	>;
	qr: (Rect & { computedWidth: string }) | null;
	lyricsWordPx: number | null;
	colours: Record<string, ColourReading>;
}

/** T-04's text: the top band's singer and song, the lyric line and the one after it (TV-77's 4.5 floor), and the
 *  bottom band's join code (DL-OWN-24). */
const TV_COLOUR_TARGETS: [string, string][] = [
	`${STAGE} header.band .chip .name`,
	`${STAGE} header.band .title`,
	`${STAGE} .ly[data-role="cur"] .ly-base`,
	`${STAGE} .ly[data-role="next"] .ly-base`,
	`${STAGE} footer.band .join .code`
].map((s): [string, string] => [s, s]);
/** T-04's parts, each of which must sit inside the panel. */
const TV_PARTS = [
	'main.scene',
	`${STAGE} header.band`,
	`${STAGE} footer.band`,
	`${STAGE} .ly[data-role="cur"]`,
	`${STAGE} footer.band .join`
];

async function readTv(tv: Page, label: string): Promise<TvReading> {
	const measured = await tv.evaluate(
		({ stage, parts, tokenNames }) => {
			const rect = (el: Element | null): Rect | null => {
				if (!el) return null;
				const r = el.getBoundingClientRect();
				return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
			};
			// SOME TOKENS ARE clamp()/max() EXPRESSIONS, so the declared value is not a number. Resolve each by
			// writing it to a probe element's font-size and reading back the computed px — the technique is the
			// measurement here, because a `rem` token also has to pass through the root's own vh-relative size.
			const cssvar = (name: string) => {
				const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
				const probe = document.createElement('div');
				probe.style.position = 'absolute';
				probe.style.visibility = 'hidden';
				probe.style.fontSize = `var(${name})`;
				document.body.appendChild(probe);
				const resolvedPx = parseFloat(getComputedStyle(probe).fontSize);
				probe.remove();
				return { raw, resolvedPx };
			};
			const overlay = (sel: string) => {
				const el = document.querySelector(sel);
				const r = rect(el);
				if (!el || !r) return null;
				return {
					rect: r,
					scrollWidth: el.scrollWidth,
					clientWidth: el.clientWidth,
					overflowsSelf: el.scrollWidth > el.clientWidth,
					clippedRight: r.right > innerWidth + 0.5,
					clippedLeft: r.x < -0.5
				};
			};
			const tokens: Record<string, { raw: string; resolvedPx: number }> = {};
			for (const name of tokenNames) tokens[name] = cssvar(name);
			const qrEl = document.querySelector(`${stage} footer.band .join svg`);
			const wordEl = document.querySelector(`${stage} .ly[data-role="cur"] .ly-base`);
			return {
				viewport: {
					w: innerWidth,
					h: innerHeight,
					docScrollW: document.documentElement.scrollWidth,
					docClientW: document.documentElement.clientWidth
				},
				rootFontPx: parseFloat(getComputedStyle(document.documentElement).fontSize),
				tokens,
				screen: document.querySelector('main.scene')?.getAttribute('data-screen') ?? 'unknown',
				overlays: Object.fromEntries(parts.map((sel) => [sel, overlay(sel)])),
				qr: qrEl ? { ...(rect(qrEl) as Rect), computedWidth: getComputedStyle(qrEl).width } : null,
				lyricsWordPx: wordEl ? parseFloat(getComputedStyle(wordEl).fontSize) : null
			};
		},
		{ stage: STAGE, parts: TV_PARTS, tokenNames: TV_TOKENS }
	);
	return { label, ...measured, colours: await readColours(tv, TV_COLOUR_TARGETS) };
}

interface RemoteReading {
	label: string;
	viewport: { w: number; h: number };
	overflow: { horizontal: boolean; scrollWidth: number; clientWidth: number };
	shell: Rect | null;
	/** Controls whose box is under the touch floor — MEASURED, not asserted. */
	undersized: { label: string; w: number; h: number; tag: string; cls: string }[];
	clippedRight: { label: string; right: number; x: number }[];
	colours: Record<string, ColourReading>;
}

/** The HOME surface's own targets (G-05 Discover, with the Now bar's line, G-18), then the SEARCH surface's —
 *  namespaced rather than merged, because `h1` and `p` exist on both and one key would overwrite the other. The old
 *  Queue tab's row title went with `/queue`. */
const REMOTE_COLOUR_TARGETS: [string, string][] = [
	['h1', 'h1'],
	['h2', 'h2'],
	[SEL.npStripWho, SEL.npStripWho],
	['p', 'p'],
	['a', 'a']
];
/** G-06's surface at `/search` (G-05's switch): its field, a row's title and byline, and its ⋯ (the phone's
 * row Add is hidden until focused, so the ⋯ is the visible control). */
const SEARCH_COLOUR_TARGETS: [string, string][] = [
	[SEL.search, SEL.search],
	[`${SEL.flatRow} .open .tx > span:first-child`, `${SEL.flatRow} .open .tx > span:first-child`],
	[`${SEL.flatRow} .sub`, `${SEL.flatRow} .sub`],
	[SEL.flatRowMore, SEL.flatRowMore]
];

async function readRemote(phone: Page, label: string): Promise<RemoteReading> {
	const measured = await phone.evaluate((appShell) => {
		const rect = (el: Element | null): Rect | null => {
			if (!el) return null;
			const r = el.getBoundingClientRect();
			return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
		};
		const de = document.documentElement;
		// Only what a thumb can actually reach: `offsetParent === null` is display:none or a fixed ancestor, and a
		// control nobody can see is not a touch target.
		const controls = [
			...document.querySelectorAll<HTMLElement>(
				'button, a[href], input, select, textarea, [role="button"], [role="radio"], [role="tab"], summary'
			)
		].filter((el) => el.offsetParent !== null);
		const describe = (el: HTMLElement) =>
			(el.getAttribute('aria-label') || el.textContent?.trim() || el.tagName).slice(0, 40);
		return {
			viewport: { w: innerWidth, h: innerHeight },
			overflow: {
				horizontal: de.scrollWidth > de.clientWidth,
				scrollWidth: de.scrollWidth,
				clientWidth: de.clientWidth
			},
			shell: rect(document.querySelector(appShell)),
			undersized: controls
				.map((el) => {
					const r = el.getBoundingClientRect();
					return {
						label: describe(el),
						w: r.width,
						h: r.height,
						tag: el.tagName.toLowerCase(),
						cls: String(el.className || '')
					};
				})
				.filter((c) => c.w < 44 || c.h < 44)
				.slice(0, 40),
			clippedRight: controls
				.map((el) => {
					const r = el.getBoundingClientRect();
					return { label: describe(el), right: r.right, x: r.x };
				})
				.filter((c) => c.right > innerWidth + 0.5)
		};
	}, SEL.phonePage);
	return { label, ...measured, colours: await readColours(phone, REMOTE_COLOUR_TARGETS) };
}

/**
 * Reaching the TV's PLAYING screen needs a real phone driven through join → process → queue: enqueue and play
 * exist only on the websocket, not as REST endpoints. It also gives the CORNER placement of JoinBadge (the
 * during-playback treatment) rather than only the HERO one, which is what `.corner .t` / `.corner .u` measure.
 */
async function roomPlaying(world: World): Promise<{ phone: Page; stop: () => Promise<void> }> {
	const worker = await startFakeWorker(world);
	const phone = await world.openPhone('P10Driver');
	// Made first, so the turn starts on the Add: the song on stage is what the TV's playing screen needs.
	await readySong(world, phone, 'caroline');
	await queueReady(phone, 'caroline');
	// Home, where the Now bar names the song (Search's field hides the bar).
	await returnHomeFromBrowse(phone);
	await expect(phone.locator(SEL.npStripTitle)).toContainText('caroline');
	return { phone, stop: () => worker.stop() };
}

/** Everything measured, on the report, because a capture driver's value is in the numbers a human reads. */
async function attach(testInfo: TestInfo, name: string, body: unknown): Promise<void> {
	await testInfo.attach(name, { body: JSON.stringify(body, null, 1), contentType: 'application/json' });
}

/** The new TV, on T-04 with the room's song on stage. */
async function openStage(world: World): Promise<Page> {
	const tv = await world.openTv();
	await expect(tv.locator(STAGE)).toBeVisible({ timeout: 30_000 });
	return tv;
}

test('the TV type scale grows with the panel rather than pinning at a clamp max', async ({ world }, testInfo) => {
	const room = await roomPlaying(world);
	try {
		const tv = await openStage(world);
		const readings: TvReading[] = [];
		for (const size of TV_SIZES) {
			await tv.setViewportSize({ width: size.w, height: size.h });
			// The scale is vh-relative, so it re-resolves on resize — but `getBoundingClientRect` in the same task
			// as the resize can read the old layout, so the wait is for the viewport the reading claims.
			await expect
				.poll(async () => tv.evaluate(() => innerWidth), { message: `viewport never became ${size.label}` })
				.toBe(size.w);
			readings.push(await readTv(tv, size.label));
		}
		await attach(
			testInfo,
			'tv-tokens.json',
			readings.map((r) => ({ label: r.label, rootFontPx: r.rootFontPx, tokens: r.tokens }))
		);

		// THE HEADER'S OWN QUESTION, as a falsifiable claim: every step up the ladder must resolve LARGER type, or
		// the scale has pinned at a ceiling and a 4K panel reads at 1080p sizes.
		for (const token of [
			'--enc-font-size-tv960-sign',
			LYRIC,
			'--enc-font-size-tv960-name',
			'--enc-font-size-tv960-body'
		]) {
			const series = readings.map((r) => ({ at: r.label, px: r.tokens[token].resolvedPx }));
			for (let i = 1; i < series.length; i++) {
				expect(
					series[i].px,
					`${token} did not grow from ${series[i - 1].at} to ${series[i].at}: ${JSON.stringify(series)}`
				).toBeGreaterThan(series[i - 1].px);
			}
		}
		// And the floor at the smallest panel: 720p is the smallest panel, so the one size where the ladder could
		// collapse; the lyric must still read larger than the root's rem.
		expect(
			readings[0].tokens[LYRIC].resolvedPx,
			`the lyric token resolved to ${readings[0].tokens[LYRIC].resolvedPx}px at 720p — read from three metres`
		).toBeGreaterThan(readings[0].rootFontPx);
	} finally {
		await room.stop();
	}
});

test('no TV surface is clipped past the right edge, at any panel size', async ({ world }, testInfo) => {
	const room = await roomPlaying(world);
	try {
		const tv = await openStage(world);
		const readings: TvReading[] = [];
		for (const size of TV_SIZES) {
			await tv.setViewportSize({ width: size.w, height: size.h });
			await expect
				.poll(async () => tv.evaluate(() => innerWidth), { message: `viewport never became ${size.label}` })
				.toBe(size.w);
			readings.push(await readTv(tv, size.label));
		}
		await attach(
			testInfo,
			'tv-overflow.json',
			readings.map((r) => ({
				label: r.label,
				screen: r.screen,
				viewport: r.viewport,
				overlays: r.overlays,
				qr: r.qr
			}))
		);

		for (const r of readings) {
			expect(
				r.viewport.docScrollW,
				`the /tv document scrolls horizontally at ${r.label}: ${JSON.stringify(r.viewport)} (screen=${r.screen})`
			).toBeLessThanOrEqual(r.viewport.docClientW);
			for (const [sel, o] of Object.entries(r.overlays)) {
				if (!o) continue; // not on stage at this moment — not a finding
				expect(o.clippedRight, `${sel} is clipped past the right edge at ${r.label}: ${JSON.stringify(o)}`).toBe(false);
				expect(o.clippedLeft, `${sel} is clipped past the left edge at ${r.label}: ${JSON.stringify(o)}`).toBe(false);
				expect(o.overflowsSelf, `${sel} overflows its own box at ${r.label}: ${JSON.stringify(o)}`).toBe(false);
			}
		}
	} finally {
		await room.stop();
	}
});

test('measured TV contrast clears WCAG AA on real computed colours', async ({ world }, testInfo) => {
	const room = await roomPlaying(world);
	try {
		const tv = await openStage(world);
		const graded: Record<string, Record<string, ContrastReading>> = {};
		for (const size of TV_SIZES) {
			await tv.setViewportSize({ width: size.w, height: size.h });
			await expect
				.poll(async () => tv.evaluate(() => innerWidth), { message: `viewport never became ${size.label}` })
				.toBe(size.w);
			graded[size.label] = gradeContrast(await readColours(tv, TV_COLOUR_TARGETS));
		}
		await attach(testInfo, 'tv-contrast.json', graded);
		for (const [label, report] of Object.entries(graded)) {
			// NON-VACUITY FIRST. A target that is not on stage is skipped rather than failed — which is right, but
			// it also means a renamed class turns this whole claim into an empty loop that passes. All six T-04
			// targets resolve with a song on stage, so a drop below five is the markup moving, not a different room.
			expect(
				Object.keys(report),
				`only ${Object.keys(report).length} contrast target(s) resolved on /tv at ${label} — the claim would ` +
					`pass on an empty measurement: ${JSON.stringify(Object.keys(report))}`
			).not.toHaveLength(0);
			expect(
				Object.keys(report).length,
				`too few contrast targets resolved at ${label} to be evidence`
			).toBeGreaterThanOrEqual(5);
			// The large-text allowance is size-dependent, so the same colour pair that clears 3:1 as large type at
			// 2160p is held to 4.5:1 at 720p — which is why every size is graded rather than just the reference one.
			const failures = failedAA(report);
			expect(failures, `TV text below WCAG AA at ${label}:\n  ${failures.join('\n  ')}`).toHaveLength(0);
		}
	} finally {
		await room.stop();
	}
});

test('the remote never scrolls horizontally, from 320px to 2400px', async ({ world }, testInfo) => {
	const room = await roomPlaying(world);
	try {
		const readings: RemoteReading[] = [];
		for (const size of REMOTE_SIZES) {
			await room.phone.setViewportSize({ width: size.w, height: size.h });
			await expect
				.poll(async () => room.phone.evaluate(() => innerWidth), { message: `viewport never became ${size.label}` })
				.toBe(size.w);
			readings.push(await readRemote(room.phone, size.label));
		}
		await attach(
			testInfo,
			'remote-geometry.json',
			readings.map((r) => ({
				label: r.label,
				viewport: r.viewport,
				overflow: r.overflow,
				shell: r.shell,
				undersized: r.undersized,
				clippedRight: r.clippedRight
			}))
		);

		for (const r of readings) {
			expect(
				r.overflow.horizontal,
				`the remote scrolls horizontally at ${r.label}: ${JSON.stringify(r.overflow)}`
			).toBe(false);
			expect(
				r.clippedRight,
				`controls sit past the right edge at ${r.label}: ${JSON.stringify(r.clippedRight)}`
			).toHaveLength(0);
			// THE PAGE COLUMN'S WIDTH IS MEASURED, NOT JUDGED: no threshold exists for how much surface beside a
			// capped column is too much. What IS asserted is the half that is unambiguous — the new phone's page column
			// never sticks out of the viewport.
			expect(r.shell, `no phone page column (${SEL.phonePage}) rendered at ${r.label}`).not.toBeNull();
			expect(
				(r.shell as Rect).right,
				`the page column reaches past the viewport at ${r.label}: ${JSON.stringify(r.shell)}`
			).toBeLessThanOrEqual(r.viewport.w + 0.5);
		}
		// The touch-floor census, on the report and deliberately unasserted — see the header.
		const census = readings.map((r) => `${r.label}: ${r.undersized.length} control(s) under ${TAP_FLOOR_PX}px`);
		testInfo.annotations.push({ type: 'touch-floor census', description: census.join('; ') });
	} finally {
		await room.stop();
	}
});

test('measured remote contrast clears WCAG AA on real computed colours', async ({ world }, testInfo) => {
	const room = await roomPlaying(world);
	try {
		const graded: Record<string, Record<string, ContrastReading>> = {};
		for (const size of REMOTE_SIZES) {
			await room.phone.setViewportSize({ width: size.w, height: size.h });
			await expect
				.poll(async () => room.phone.evaluate(() => innerWidth), { message: `viewport never became ${size.label}` })
				.toBe(size.w);
			graded[size.label] = gradeContrast(await readColours(room.phone, REMOTE_COLOUR_TARGETS));
		}
		// A TYPED QUERY, in its own pass: G-06's field and song cards live on `/search`, not on home, so those
		// targets would skip SILENTLY in the pass above. At 390, as its label says: the loop leaves the phone at 1440,
		// where the results are the canvas's cards rather than the phone's rows.
		await room.phone.setViewportSize({ width: 390, height: 844 });
		await openBrowseFromHome(room.phone);
		await room.phone.locator(SEL.search).fill('caroline');
		await room.phone.locator(SEL.flatRow).first().waitFor({ state: 'attached' });
		graded['390w / searched'] = gradeContrast(await readColours(room.phone, SEARCH_COLOUR_TARGETS));

		await attach(testInfo, 'remote-contrast.json', graded);
		for (const [label, report] of Object.entries(graded)) {
			// NON-VACUITY, same reason as the TV arm: an absent target is skipped, so a renamed class would empty
			// the loop rather than fail it.
			expect(
				Object.keys(report).length,
				`only ${Object.keys(report).length} contrast target(s) resolved on the remote at ${label} — the claim ` +
					`would pass on an empty measurement: ${JSON.stringify(Object.keys(report))}`
			).toBeGreaterThanOrEqual(3);
			const failures = failedAA(report);
			expect(failures, `remote text below WCAG AA at ${label}:\n  ${failures.join('\n  ')}`).toHaveLength(0);
		}
	} finally {
		await room.stop();
	}
});
