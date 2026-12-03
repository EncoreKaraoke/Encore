/*
 * ROOM REACTIONS, end to end on the real core: what the server sends to whom, and where the TV draws it.
 *
 * WIRING (server.ts itself, not a copy): every phone's and the TV's WebSocket frames are recorded. A fan's raw
 * `room:react` must reach the TV as `room:reacted` (the positive control that makes the rest mean something);
 * no phone may ever receive one; the singer's own raw frame, and a fan's after the room switched reactions off,
 * must reach nobody.
 *
 * GEOMETRY (#1467): discs float up behind the lyrics, so they may cross a lyric row or the chrome, but only UNDER
 * it. While phones burst, every sample reads what the layout engine resolved: each disc as drawn (its sway
 * included) lies inside the safe area on all four sides, and the layer's tier is below the lyrics and every piece
 * of TV chrome — at 720p, 1080p and 4K, and at the largest lyric scale. The on-screen bound is the release
 * spacing's, ceil(4000 / 800) = 5. A frozen disc over a row's words then checks the PAINTED result (#1485).
 */
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { goOffline } from '../../world/actors';
import { burst, countMounts, mounted, putRoom, stage } from '../../world/reactions';
import { MAX_LYRICS_SCALE_PCT } from '$lib/contract';
import { TAP } from '../gate/measured-design-register';
import type { Page } from '@playwright/test';

const SAMPLE_MS = 80;
/** A burst's whole stream: the first disc's longest rise (4 s) plus the next ones' spacing, with slack for a TV
 *  that hears the burst late on a loaded box. */
const SAMPLE_WINDOW_MS = 7_000;
/** ceil(RISE_MS / SPACING_MS) in tv/Reactions.svelte: the most discs the release spacing ever has on screen. */
const ON_SCREEN_BOUND = 5;
/** MAX_WAITING in tv/Reactions.svelte. */
const MAX_WAITING = 6;
/** Long enough for any frame the server sends to have arrived. */
const SETTLE_MS = 1_500;

interface Box {
	l: number;
	t: number;
	r: number;
	b: number;
}
interface Sample {
	discs: Box[];
	/** Each piece of chrome on screen, with the tier it paints on relative to the reactions layer's siblings. */
	chrome: { cls: string; box: Box; z: number }[];
	laneZ: number;
	safeX: number;
	safeY: number;
	vw: number;
	vh: number;
}

/** A raw `room:react` on a NEW socket from this page, so it carries the page's own session cookie. */
async function rawReact(page: Page, kind = 'clap'): Promise<void> {
	await page.evaluate(
		(kind) =>
			new Promise<void>((resolve, reject) => {
				const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
				ws.onopen = () => {
					ws.send(JSON.stringify({ type: 'room:react', kind }));
					setTimeout(() => (ws.close(), resolve()), 200);
				};
				ws.onerror = () => reject(new Error('raw socket failed'));
			}),
		kind
	);
}

/** Every disc and every box it must stay clear of, in one round trip so they describe one frame. */
async function sample(tv: Page): Promise<Sample> {
	return tv.evaluate(
		(sel) => {
			const box = (r: DOMRect) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom });
			// The safe-area insets as the engine resolves them: each token is a max() of env() and viewport terms.
			const probe = document.createElement('div');
			probe.style.cssText = 'position:absolute;visibility:hidden;width:var(--tv-safe-x);height:var(--tv-safe-y)';
			document.querySelector(sel.tv)!.appendChild(probe);
			const { width: safeX, height: safeY } = probe.getBoundingClientRect();
			probe.remove();
			const lane = document.querySelector(sel.lane);
			// The tier an element paints on beside the layer: the outermost z-index set between it and the layer's
			// container (an unset wrapper, like the corner's, forms no stacking context, so the inner one counts).
			const tierOf = (el: Element) => {
				let z = 0;
				for (let n: Element | null = el; n && n !== lane?.parentElement; n = n.parentElement) {
					const v = getComputedStyle(n).zIndex;
					if (v !== 'auto') z = Number(v);
				}
				return z;
			};
			const chrome: { cls: string; box: Box; z: number }[] = [];
			for (const [cls, q] of Object.entries(sel.chrome))
				for (const el of document.querySelectorAll(q)) {
					const r = el.getBoundingClientRect();
					if (r.height > 0) chrome.push({ cls, box: box(r), z: tierOf(el) });
				}
			return {
				// The disc AS DRAWN: the sway wrapper carries the sideways travel the outer box does not.
				discs: [...document.querySelectorAll(sel.disc)].map((d) => box(d.firstElementChild!.getBoundingClientRect())),
				chrome,
				laneZ: lane ? Number(getComputedStyle(lane).zIndex) : NaN,
				safeX,
				safeY,
				vw: window.innerWidth,
				vh: window.innerHeight
			};
		},
		{
			tv: SEL.tvRoot,
			lane: SEL.tvReactionLane,
			disc: SEL.tvReaction,
			chrome: {
				lyrics: SEL.lyrics,
				lyric: SEL.lyricsRow,
				lowerThird: SEL.lowerThird,
				upnext: '.upnext',
				corner: '.corner',
				copyChip: '.copy-slot',
				fullscreen: '.fs-btn',
				status: '.status'
			}
		}
	);
}

async function sampleWindow(tv: Page, ms: number): Promise<Sample[]> {
	const samples: Sample[] = [];
	const until = Date.now() + ms;
	while (Date.now() < until) {
		samples.push(await sample(tv));
		await tv.waitForTimeout(SAMPLE_MS);
	}
	return samples;
}

/** Every disc that left the safe area, and every piece of chrome not on a tier above the layer. */
function misplaced(samples: Sample[], label: string) {
	const outside: unknown[] = [];
	const over: unknown[] = [];
	for (const [i, s] of samples.entries()) {
		for (const d of s.discs)
			if (d.l < s.safeX - 0.5 || d.r > s.vw - s.safeX + 0.5 || d.t < s.safeY - 0.5 || d.b > s.vh - s.safeY + 0.5)
				outside.push({ label, sample: i, disc: d, safeX: s.safeX, safeY: s.safeY });
		for (const ch of s.chrome)
			if (!(ch.z > s.laneZ)) over.push({ label, sample: i, cls: ch.cls, z: ch.z, lane: s.laneZ });
	}
	return { outside, over };
}
const peakOf = (samples: Sample[]) => Math.max(...samples.map((s) => s.discs.length));

test('the server sends a reaction to the TV only, and refuses the singer and a room that turned them off', async ({
	world
}) => {
	const { worker, star, fans, tv, frames } = await stage(world, 1);
	try {
		// Positive control: a fan's REAL taps — the Cheer key, then one reaction — send exactly one room:react, and it
		// reaches the TV. Pointer clicks, so Playwright's actionability check refuses a button hit-testing cannot reach.
		const fan = fans[0];
		await fan.locator(SEL.npCheerKey).click({ timeout: 5_000 });
		await expect(fan.locator(SEL.npCheer)).toHaveCount(4);
		// Focus follows the tap into the tray: the key that had it is gone.
		await expect(fan.locator(SEL.npCheer).first()).toBeFocused();
		await expect(fan.locator(SEL.npStripLink), 'the tray takes the now-line’s place').toHaveCount(0);
		// Every key in the tray clears the 44 px tap floor, at 320 too. measured-hit-extents sweeps an idle room only.
		// The layout box (offset*), not the rect: the tray's rise-in scale is still settling at this point.
		for (const width of [390, 320]) {
			await fan.setViewportSize({ width, height: 844 });
			for (const key of await fan.locator(`${SEL.npCheer}, ${SEL.npCheersClose}`).all()) {
				const side = await key.evaluate((e) =>
					Math.min((e as HTMLElement).offsetWidth, (e as HTMLElement).offsetHeight)
				);
				expect(side, `${width}px: a cheer key under the tap floor`).toBeGreaterThanOrEqual(TAP);
			}
		}
		await fan.locator(SEL.npCheer).first().click({ timeout: 5_000 });
		const tapped = Date.now();
		await expect.poll(() => frames.tv.length, { message: 'a fan reaction never reached the TV' }).toBe(1);
		await expect.poll(() => mounted(tv)).toBe(1);

		// The tray gives the strip back 6 s after the LAST tap: still up a second short of that, gone soon after.
		await fan.waitForTimeout(Math.max(0, 5_000 - (Date.now() - tapped)));
		await expect(fan.locator(SEL.npCheers), 'the tray closed before 6 s with no tap').toHaveCount(1);
		await expect(fan.locator(SEL.npCheers)).toHaveCount(0, { timeout: 3_000 });
		await expect(fan.locator(SEL.npStripLink)).toHaveCount(1);
		// A tray that closes by itself hands focus back to the key, not to <body>.
		await expect(fan.locator(SEL.npCheerKey), 'focus fell out of the strip when the tray timed out').toBeFocused();
		// ✕ gives it back at once, with focus on the key that opened it.
		await fan.locator(SEL.npCheerKey).click({ timeout: 5_000 });
		await fan.locator(SEL.npCheersClose).click({ timeout: 5_000 });
		await expect(fan.locator(SEL.npCheers)).toHaveCount(0);
		await expect(fan.locator(SEL.npCheerKey)).toBeFocused();

		// The link drops with the tray open: "Reconnecting…" wins the title slot at once, not when the tray's 6 s
		// timer runs out (once measured at 7.46 s), and the key rests, so no tap can be dropped silently.
		await fan.locator(SEL.npCheerKey).click({ timeout: 5_000 });
		await expect(fan.locator(SEL.npCheers)).toHaveCount(1);
		const dropped = Date.now();
		await goOffline(fan);
		await expect(fan.locator(SEL.npStripOffline)).toBeVisible({ timeout: 4_000 });
		expect(Date.now() - dropped, 'the cue waited for the tray to time out').toBeLessThan(5_000);
		expect(await fan.locator(SEL.npCheers).count(), 'the tray stayed open offline').toBe(0);
		await expect(fan.locator(SEL.npCheerKey)).toHaveAttribute('inert');
		await expect(fan.locator(SEL.npCheerKey)).toHaveCSS('visibility', 'hidden');
		await fan.context().setOffline(false);
		await expect(fan.locator(SEL.npCheerKey)).not.toHaveAttribute('inert', { timeout: 20_000 });

		// The tray CLOSES with the setting, not merely hides: off and straight back on inside the tray's 6 s, and the
		// strip shows the transport again. A one-shot count, not a retrying assertion, which the timer would satisfy.
		await fan.locator(SEL.npCheerKey).click({ timeout: 5_000 });
		await putRoom(star, { tvReactions: false });
		await expect(fan.locator(SEL.npCheerKey)).toHaveAttribute('inert');
		await putRoom(star, { tvReactions: true });
		await expect(fan.locator(SEL.npCheerKey)).not.toHaveAttribute('inert');
		expect(await fan.locator(SEL.npCheers).count(), 'the tray reopened by itself').toBe(0);

		// The singer cheering their own song: refused by the server, not just hidden on the phone. The key rests in
		// its slot so the strip does not shift (dock-cls.spec.ts), with no button left to find or tap.
		await expect(star.locator(SEL.npCheerKey)).toHaveAttribute('inert');
		await expect(star.locator(SEL.npCheerKey)).toHaveCSS('visibility', 'hidden');
		await rawReact(star, 'heart');
		await tv.waitForTimeout(SETTLE_MS);
		expect(frames.tv.length, "the singer's own room:react reached the TV").toBe(1);
		expect(await mounted(tv)).toBe(1);

		// "Reactions on TV" off: the server drops a fan's frame, so the TV's socket hears nothing.
		await fan.locator(SEL.npCheerKey).click({ timeout: 5_000 });
		await expect(fan.locator(SEL.npCheers)).toHaveCount(1);
		await putRoom(star, { tvReactions: false });
		// An open tray closes with the setting, and the key rests in its slot.
		await expect(fan.locator(SEL.npCheers)).toHaveCount(0);
		await expect(fan.locator(SEL.npCheerKey)).toHaveAttribute('inert');
		await tv.waitForTimeout(1_000); // a full bucket again, so only the setting can refuse it
		await rawReact(fans[0], 'clap');
		await tv.waitForTimeout(SETTLE_MS);
		expect(frames.tv.length, 'a reaction reached the TV with "Reactions on TV" off').toBe(1);

		// No phone ever heard one: not the fan who sent them, not the singer.
		expect(frames.fans[0], 'a fan phone received room:reacted').toEqual([]);
		expect(frames.star, "the singer's phone received room:reacted").toEqual([]);
	} finally {
		await worker.stop();
	}
});

test('bursts rise inside the safe area, under the lyrics and the TV chrome, at 720p, 1080p, 4K and the largest lyric scale', async ({
	world
}) => {
	const { worker, star, fans, tv, frames } = await stage(world, 2);
	try {
		const outside: unknown[] = [];
		const over: unknown[] = [];
		const cases = [
			{ w: 1920, h: 1080, scale: 100 },
			{ w: 1280, h: 720, scale: 100 },
			{ w: 3840, h: 2160, scale: 100 },
			{ w: 1920, h: 1080, scale: MAX_LYRICS_SCALE_PCT }
		];
		for (const c of cases) {
			const label = `${c.w}x${c.h} @${c.scale}%`;
			await putRoom(star, { lyricsScalePct: c.scale });
			await tv.setViewportSize({ width: c.w, height: c.h });
			// Settle the new layout, and refill every bucket from the previous case.
			await tv.waitForTimeout(3_200);
			const before = await mounted(tv);
			await burst(fans);
			const samples = await sampleWindow(tv, SAMPLE_WINDOW_MS);

			expect(peakOf(samples), `${label}: no reaction reached the TV`).toBeGreaterThan(0);
			expect(peakOf(samples), `${label}: more on screen than the release spacing allows`).toBeLessThanOrEqual(
				ON_SCREEN_BOUND
			);
			// 9 taps each inside one tick: the bucket lets 3 through per phone, plus at most one refill each.
			const n = (await mounted(tv)) - before;
			expect(n, `${label}: ${n} discs mounted — the per-singer rate limit did not hold`).toBeLessThanOrEqual(
				2 * (3 + 1)
			);
			expect(
				samples.some((s) => s.chrome.some((ch) => ch.cls === 'lyric')),
				`${label}: no lyric row on screen to measure`
			).toBe(true);
			// The rise must actually cover the stage: some disc climbs past the middle of the screen.
			expect(
				samples.some((s) => s.discs.some((d) => d.t < s.vh / 2)),
				`${label}: no disc rose past the middle`
			).toBe(true);
			const m = misplaced(samples, label);
			outside.push(...m.outside);
			over.push(...m.over);
		}
		expect(outside, 'a reaction disc left the safe area').toEqual([]);
		expect(over, 'a reaction disc would paint over the lyrics or the TV chrome').toEqual([]);
		expect([...frames.fans.flat(), ...frames.star], 'a phone received room:reacted').toEqual([]);
	} finally {
		await worker.stop();
	}
});

/** Pixels of `a` that differ from `b`, per pixel, decoded in the page: true where any channel moved past `tol`. */
async function pixelDiff(tv: Page, a: Buffer, b: Buffer, tol = 24): Promise<boolean[]> {
	return tv.evaluate(
		async ({ a, b, tol }) => {
			const read = async (b64: string) => {
				const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
				const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
				c.drawImage(bmp, 0, 0);
				return c.getImageData(0, 0, bmp.width, bmp.height).data;
			};
			const [pa, pb] = await Promise.all([read(a), read(b)]);
			const out: boolean[] = [];
			for (let i = 0; i < pa.length; i += 4)
				out.push(Math.max(...[0, 1, 2].map((k) => Math.abs(pa[i + k] - pb[i + k]))) > tol);
			return out;
		},
		{ a: a.toString('base64'), b: b.toString('base64'), tol }
	);
}

// The tier check above reads z-index numbers; this one reads what PAINTS (#1485). A wrapper that forms its own
// stacking context with no z-index would pass the numbers and still put the discs over the words.
test('where a disc crosses a lyric row, the row’s pixels win', async ({ world }) => {
	const { worker, fans, tv } = await stage(world, 1);
	try {
		await burst(fans);
		// The first frame a disc is fully faded in, every animation freezes; that disc, in its own layer, is then moved
		// over a lyric row's words (a rising disc rarely crosses the narrow centred text by itself).
		const hit = await tv.evaluate(
			({ disc, row }) =>
				new Promise<{ disc: number; row: number; x: number; y: number; w: number; h: number } | null>((resolve) => {
					const until = performance.now() + 9_000;
					const tick = () => {
						const discs = [...document.querySelectorAll<HTMLElement>(disc)];
						const di = discs.findIndex((d) => getComputedStyle(d).opacity === '1');
						if (di >= 0) {
							for (const an of document.getAnimations()) an.pause();
							const rows = [...document.querySelectorAll(row)].filter((r) => r.textContent?.trim());
							const ri = 0;
							const range = document.createRange();
							range.selectNodeContents(rows[ri]);
							const t = range.getBoundingClientRect();
							const a = discs[di].firstElementChild!.getBoundingClientRect();
							discs[di].style.translate =
								`${t.left + t.width / 2 - (a.left + a.width / 2)}px ${t.top + t.height / 2 - (a.top + a.height / 2)}px`;
							const m = discs[di].firstElementChild!.getBoundingClientRect();
							const x = Math.max(m.left, t.left);
							const y = Math.max(m.top, t.top);
							const w = Math.min(m.right, t.right) - x;
							const h = Math.min(m.bottom, t.bottom) - y;
							return resolve({
								disc: di,
								row: ri,
								x: Math.ceil(x),
								y: Math.ceil(y),
								w: Math.floor(w),
								h: Math.floor(h)
							});
						}
						if (performance.now() > until) return resolve(null);
						requestAnimationFrame(tick);
					};
					requestAnimationFrame(tick);
				}),
			{ disc: SEL.tvReaction, row: SEL.lyricsRow }
		);
		expect(hit, 'no disc faded in').not.toBeNull();
		expect(hit!.w * hit!.h, 'the disc did not land on the words').toBeGreaterThan(400);
		const clip = { x: hit!.x, y: hit!.y, width: hit!.w, height: hit!.h };
		const hide = (discHidden: boolean, rowHidden: boolean) =>
			tv.evaluate(
				({ disc, row, h, d, r }) => {
					(document.querySelectorAll(disc)[h.disc] as HTMLElement).style.visibility = d ? 'hidden' : '';
					const rows = [...document.querySelectorAll(row)].filter((e) => e.textContent?.trim());
					(rows[h.row] as HTMLElement).style.visibility = r ? 'hidden' : '';
				},
				{ disc: SEL.tvReaction, row: SEL.lyricsRow, h: hit!, d: discHidden, r: rowHidden }
			);
		const shot = async (discHidden: boolean, rowHidden: boolean) => {
			await hide(discHidden, rowHidden);
			return tv.screenshot({ clip });
		};
		const both = await shot(false, false);
		const rowOnly = await shot(true, false);
		const discOnly = await shot(false, true);
		const neither = await shot(true, true);
		await hide(false, false);
		// The row's own pixels in this patch: where it paints over the bare stage.
		const glyph = await pixelDiff(tv, rowOnly, neither);
		const glyphs = glyph.filter(Boolean).length;
		expect(glyphs, 'the crossed row paints nothing in the overlap, so this proves nothing').toBeGreaterThan(20);
		// On those pixels, both visible must look like the row, not like the disc.
		const likeDisc = await pixelDiff(tv, both, discOnly);
		const likeRow = await pixelDiff(tv, both, rowOnly);
		const won = glyph.filter((g, i) => g && likeDisc[i] && !likeRow[i]).length;
		// About 0.73 when the words are on top (antialiased edges and the stroke blend with what is under them); about
		// 0.04 with the reel in a z-index-less stacking context, which the tier check above lets through.
		expect(won / glyphs, `the row won ${won} of its ${glyphs} pixels under the disc`).toBeGreaterThan(0.5);
	} finally {
		await worker.stop();
	}
});

test('on a copy TV the discs rise inside the safe area, under the chip and the join card', async ({
	world,
	browser
}) => {
	const { worker, fans } = await stage(world, 2);
	// A second screen with no seat cookie: a copy. It hears every room:reacted the real TV does.
	const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, baseURL: world.baseURL });
	try {
		const copy = await ctx.newPage();
		await copy.goto('/tv');
		await copy.locator(SEL.tvConnected).waitFor({ state: 'attached' });
		await expect(copy.locator('.copy-slot .copy-chip')).toBeAttached({ timeout: 30_000 });
		await expect(copy.locator(SEL.lyricsRow).first()).toBeAttached({ timeout: 25_000 });
		await expect(copy.locator('.corner'), 'a copy shows the join card').toBeVisible();
		await countMounts(copy);
		const outside: unknown[] = [];
		const over: unknown[] = [];
		// TV-shaped at two sizes, then a phone reading along, where the chip sits top-left.
		for (const [w, h] of [
			[1920, 1080],
			[1280, 720],
			[390, 844]
		]) {
			const label = `${w}x${h}`;
			await copy.setViewportSize({ width: w, height: h });
			// A tap wakes the chip for 10 s, so it is on screen for the whole window measured below.
			await copy.mouse.click(w / 2, h / 2);
			await expect(copy.locator('.copy-slot .copy-chip')).toBeVisible();
			await copy.waitForTimeout(SETTLE_MS);
			await burst(fans);
			const samples = await sampleWindow(copy, SAMPLE_WINDOW_MS);
			expect(peakOf(samples), `${label}: no reaction reached the copy`).toBeGreaterThan(0);
			expect(
				samples.every((s) => s.chrome.some((ch) => ch.cls === 'copyChip')),
				`${label}: the chip was not on screen to measure`
			).toBe(true);
			const m = misplaced(samples, label);
			outside.push(...m.outside);
			over.push(...m.over);
		}
		expect(outside, 'a reaction disc on the copy left the safe area').toEqual([]);
		expect(over, 'a reaction disc on the copy would paint over the chip, the lyrics or the TV chrome').toEqual([]);
	} finally {
		await ctx.close();
		await worker.stop();
	}
});

test('a room of five bursting at once: the waiting line drops the oldest, the screen stays within its bound', async ({
	world
}) => {
	const { worker, fans, tv } = await stage(world, 5);
	try {
		// 5 x 3 = 15 through the server's buckets; the TV's waiting line holds MAX_WAITING.
		await burst(fans);
		// Until the stream drains, not a fixed 8 s: each release waits on the last disc's animation start, which a
		// starved TV runs late, so the full line can outlast any wall-clock window (#2221). A real drop still fails.
		const samples: Sample[] = [];
		let n = -1;
		let still = Date.now();
		for (const end = Date.now() + 20_000; Date.now() < end; await tv.waitForTimeout(SAMPLE_MS)) {
			samples.push(await sample(tv));
			const now = await mounted(tv);
			if (now !== n) [n, still] = [now, Date.now()];
			else if (n >= MAX_WAITING && Date.now() - still >= 2_000) break;
		}
		expect(peakOf(samples)).toBeLessThanOrEqual(ON_SCREEN_BOUND);
		expect(n, 'the stream should deliver the full waiting line').toBeGreaterThanOrEqual(MAX_WAITING);
		expect(n, 'the oldest waiting reactions should have dropped out').toBeLessThan(15);
	} finally {
		await worker.stop();
	}
});

/** How long the TV's main thread is held right after the first disc mounts: a long frame on a busy TV. */
const STALL_MS = 400;

test('a disc whose first frame is late still holds the on-screen bound', async ({ world }) => {
	const { worker, fans, tv } = await stage(world, 1);
	try {
		// Hold the main thread once, as the first disc mounts and before it can paint: its rise starts STALL_MS late
		// while the wall clock runs on. Nightly 44844250303 caught the same overlap from a slow frame on CI.
		await tv.evaluate(
			({ q, ms }) => {
				const w = window as unknown as { __stalled: number };
				w.__stalled = 0;
				const mo = new MutationObserver((records) => {
					if (!records.some((m) => [...m.addedNodes].some((n) => n instanceof Element && n.matches(q)))) return;
					mo.disconnect();
					const until = performance.now() + ms;
					while (performance.now() < until);
					w.__stalled++;
				});
				mo.observe(document.body, { childList: true, subtree: true });
			},
			{ q: SEL.tvReaction, ms: STALL_MS }
		);
		await burst(fans);
		const samples = await sampleWindow(tv, SAMPLE_WINDOW_MS);
		const stalled = await tv.evaluate(() => (window as unknown as { __stalled: number }).__stalled);
		expect(stalled, 'the stall never ran, so this proves nothing').toBe(1);
		expect(peakOf(samples), 'the burst never put two discs on screen at once').toBeGreaterThanOrEqual(2);
		// The spacing runs from each disc's animation start, so a late frame delays the line instead of bunching it.
		expect(peakOf(samples), 'a late first frame let the line bunch past its bound').toBeLessThanOrEqual(
			ON_SCREEN_BOUND
		);
	} finally {
		await worker.stop();
	}
});

test('with reduced motion the stream still releases every disc in turn', async ({ world }) => {
	const { worker, fans, tv } = await stage(world, 1);
	try {
		// The fade, not the rise, starts each disc's spacing here: the line must not stall on the first one.
		await tv.emulateMedia({ reducedMotion: 'reduce' });
		await burst(fans);
		await expect
			.poll(() => mounted(tv), { message: 'the waiting line stalled after the first disc' })
			.toBeGreaterThanOrEqual(3);
		// Each disc only fades in place: no rise, and no sway.
		const names = await tv.evaluate((q) => {
			const lane = document.querySelector(q);
			return [...new Set((lane?.getAnimations({ subtree: true }) ?? []).map((a) => (a as CSSAnimation).animationName))];
		}, SEL.tvReactionLane);
		expect(
			names.every((n) => n.endsWith('fade')),
			`reduced motion ran ${names.join(', ')}`
		).toBe(true);
	} finally {
		await worker.stop();
	}
});
