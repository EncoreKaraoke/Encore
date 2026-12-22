// ENC-TVF-010 (TV-08, TV-20..25, TV-68, TV-70, TV-73) in a real browser: the C11 gallery's live case, the engine on a
// song clock the test drives (`window.encLyricClock`), at 960 × 540.
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { frameQuery } from '$lib/gallery/enc/registry';
import { HOLD_SEC } from '$lib/tv/stage/lyricsEngine';
import { tvBudget } from '../playwright/world/tv';
import { WRAP_LINE_SEC, WRAP_LINES } from '$lib/gallery/enc/wrap-doc';

test.describe.configure({ mode: 'default' });

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame?frame=tv&section=C11', '[data-case="live"]');
	await context.close();
});
test.afterAll(async () => gallery?.stop());

const LIVE = '[data-case="live"]';
type Clock = { now(): number; seek(s: number): void; drift(ms: number): void; pause(): void; play(): void };

async function open(page: Page): Promise<void> {
	await page.setViewportSize({ width: 960, height: 540 });
	const q = frameQuery({ frame: 'tv', phase: 'peak', reduceMotion: true, section: 'C11' });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}&case=live`, { waitUntil: 'networkidle' });
	await page.waitForFunction(() => 'encLyricClock' in window);
}
const clock = (page: Page, fn: (c: Clock) => unknown) =>
	page.evaluate(`(${fn.toString()})(window.encLyricClock)`) as Promise<unknown>;
const seek = (page: Page, s: number) =>
	page.evaluate((s) => (window as never as { encLyricClock: Clock }).encLyricClock.seek(s), s);
const cur = (page: Page) => page.locator(`${LIVE} .ly[data-role="cur"]:not(.instrumental)`);

/** The current line's wipe pairs: each animation's time against the clock's (ms since the line's start). */
const pairs = (page: Page, lineStart: number) =>
	page.evaluate((start) => {
		const c = (window as never as { encLyricClock: Clock }).encLyricClock;
		const want = (c.now() - start) * 1000;
		const ly = document.querySelector('[data-case="live"] .ly[data-role="cur"]:not(.instrumental)')!;
		return [...ly.querySelectorAll('.row')].map((row) => {
			const parts = [row.querySelector('.ly-wipe')!, row.querySelector('.ly-fill')!];
			const anims = parts.flatMap((el) => el.getAnimations());
			return anims.map((a) => ({
				off: Math.abs(Number(a.currentTime) - want),
				state: a.playState,
				rate: a.playbackRate,
				timing: (a.effect as KeyframeEffect).getTiming(),
				offsets: (a.effect as KeyframeEffect).getKeyframes().map((k) => k.computedOffset)
			}));
		});
	}, lineStart);

test('TV-08: the 40-character line is two rows; the 64-letter word is cut into rows that fit, never wrapped or clipped', async ({
	page
}) => {
	await open(page);
	await seek(page, 5);
	await expect(cur(page).locator('.row')).toHaveCount(2);
	await expect(cur(page).locator('.row .ly-base').first()).toHaveText('And I have been doing');
	// #5655: cut at its letters, so each row is one visual line under its own wipe.
	await seek(page, 19.2);
	await expect(cur(page).locator('.row')).toHaveCount(2);
	// #5970: clipped means the row's text past its box. scrollWidth rounds a transformed box's overflow out to a whole
	// pixel, which read as 1 px on two nightlies with both rows whole on screen.
	const cut = async () => {
		const rows = await cur(page)
			.locator('.row')
			.evaluateAll((rows) =>
				rows.map((r) => {
					const box = r.getBoundingClientRect();
					const text = document.createRange();
					text.selectNodeContents(r.querySelector('.ly-base') ?? r);
					const t = text.getBoundingClientRect();
					return { left: box.left - t.left, right: t.right - box.right, sw: r.scrollWidth, cw: r.clientWidth };
				})
			);
		return rows.some((r) => r.left > 0.5 || r.right > 0.5) ? JSON.stringify(rows) : '';
	};
	// #6060: the fit runs from a ResizeObserver in the frame after the line change; a read before it finds the rows at
	// full size, unfolded and never painted (704 px in 698). Read until it fits: a row still cut after 1 s is a real clip.
	await expect.poll(cut, { timeout: 1000 }).toBe('');
	await expect(cur(page)).not.toHaveAttribute('data-step', 'wrap');
});

test('T-04 §3 fitLys: as the lines move up, current and next always show and no row text is cut', async ({ page }) => {
	await open(page);
	const failures: string[] = [];
	for (const s of [0.5, 3, 5, 9, 12, 16, 19.2, 24]) {
		await seek(page, s);
		await page.waitForTimeout(200);
		// The fold runs from a ResizeObserver, inside the next frame after the line change: a read before that frame
		// (a loaded host can go 200 ms without one) finds the new stack unfolded, which is never painted.
		await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
		// A line change glides the rows for --enc-motion-duration-ui (320 ms, #3684): the fit is read at rest, after it.
		await page.waitForFunction(() =>
			[...document.querySelectorAll('[data-case="live"] .lyrics .ly')].every((r) =>
				r.getAnimations().every((a) => a.playState !== 'running')
			)
		);
		// #5654: on a loaded host the line change itself can land after these waits (the engine's check runs from a timer
		// that fires late), so the read can still find the stack before its fold. Read again until it fits, for up to
		// 500 ms, short of the next line change (9 s reads before 10 s's line): a stack still cut then is a real fit bug.
		const read = () =>
			page.evaluate((s) => {
				const el = document.querySelector<HTMLElement>('[data-case="live"] .lyrics')!;
				const box = el.getBoundingClientRect();
				const out: string[] = [];
				for (const ly of el.querySelectorAll<HTMLElement>('.ly')) {
					const role = ly.getAttribute('data-role');
					const hidden = ly.getAttribute('data-fit') === 'hidden';
					if (hidden && (role === 'cur' || role === 'next')) out.push(`${s}s: the ${role} line is hidden`);
					if (hidden) continue;
					const text = document.createRange();
					text.selectNodeContents(ly);
					const r = text.getBoundingClientRect();
					if (r.top < box.top - 1 || r.bottom > box.bottom + 1) out.push(`${s}s: the ${role} line's text is cut`);
				}
				return out;
			}, s);
		let out = await read();
		for (const until = Date.now() + 500; out.length && Date.now() < until; out = await read())
			await page.waitForTimeout(100);
		failures.push(...out);
	}
	expect(failures, failures.join('\n')).toEqual([]);
});

test('TV-21: one clip-and-mirror pair on the lit row only, offsets from the word times; row 2 takes over', async ({
	page
}) => {
	await open(page);
	await seek(page, 5);
	await expect(cur(page).locator('.row')).toHaveCount(2);
	const rows = await pairs(page, 4.5);
	// T-04 §8 (TVS-28): one wipe at a time, so row 2 has no pair until it sings (a paused one holds a layer too).
	expect(rows.map((r) => r.length)).toEqual([2, 0]);
	const [wipe, fill] = rows[0]!;
	expect(fill!.offsets).toEqual(wipe!.offsets);
	expect(wipe!.timing.delay).toBe(0);
	// Row 1 is "And I have been doing": its second word starts 0.6 s into the row's 2.9 s span, and the pair runs on
	// HOLD_SEC past it (#3611), so each offset is over both.
	expect(rows[0]![0]!.offsets.some((o) => Math.abs((o ?? -1) - 0.6 / (2.9 + HOLD_SEC)) < 0.001)).toBe(true);
	const classes = await cur(page).evaluate((ly) => [...ly.querySelectorAll('*')].flatMap((e) => [...e.classList]));
	expect(classes.some((c) => /active|done/.test(c))).toBe(false);
	// Row 2 starts at 7.5 s: from there it holds the pair, and row 1, sung, rests with none.
	await seek(page, 7.6);
	await expect.poll(async () => (await pairs(page, 7.5)).map((r) => r.length)).toEqual([0, 2]);
});

test('TV-68: while a line plays, the lyric stack sees no mutation and no custom-property write', async ({ page }) => {
	await open(page);
	await seek(page, 4.6);
	await expect(cur(page).locator('.row')).toHaveCount(2);
	await page.waitForTimeout(300);
	const seen = await page.evaluate(async () => {
		const stack = document.querySelector('[data-case="live"] .lyrics')!;
		let mutations = 0;
		let props = 0;
		const real = CSSStyleDeclaration.prototype.setProperty;
		CSSStyleDeclaration.prototype.setProperty = function (...a: Parameters<typeof real>) {
			if (a[0].startsWith('--')) props++;
			return real.apply(this, a);
		};
		const mo = new MutationObserver((r) => (mutations += r.length));
		mo.observe(stack, { subtree: true, childList: true, attributes: true, characterData: true });
		// The rest of the line: 4.9 s to 8.9 s, one line, nothing per word.
		await new Promise((r) => setTimeout(r, 3500));
		mo.disconnect();
		CSSStyleDeclaration.prototype.setProperty = real;
		return { mutations, props };
	});
	expect(seen).toEqual({ mutations: 0, props: 0 });
});

test('TV-22, #4331: 30 ms of drift is left alone; 120 ms eases back, never moving the wipe a frame off its pace', async ({
	page
}) => {
	await open(page);
	await seek(page, 5);
	await page.waitForTimeout(300);
	await clock(page, (c) => c.drift(30));
	await page.waitForTimeout(350);
	const rows = await pairs(page, 4.5);
	expect(rows[0]![0]!.off).toBeGreaterThan(15);
	// 120 ms more: the wipe is about 150 ms off the clock, which it eases back from.
	await clock(page, (c) => c.drift(120));
	// Every frame for 1 s, the lit wipe's step against the frame's: a jump would show as a step of its whole gap.
	const worst = await page.evaluate(
		() =>
			new Promise<number>((done) => {
				const lit = () =>
					[...document.querySelectorAll('[data-case="live"] .ly[data-role="cur"]:not(.instrumental) .ly-wipe')]
						.flatMap((el) => el.getAnimations())
						.find((a) => a.playState === 'running');
				let last: { a: Animation; ts: number; t: number } | null = null;
				let worst = 0;
				const end = performance.now() + 1000;
				const tick = (ts: number) => {
					const a = lit();
					const t = Number(a?.currentTime);
					if (a && last?.a === a) worst = Math.max(worst, Math.abs(t - last.t - (ts - last.ts)));
					last = a ? { a, ts, t } : null;
					if (ts < end) requestAnimationFrame(tick);
					else done(worst);
				};
				requestAnimationFrame(tick);
			})
	);
	expect(worst, 'the largest step off the frame, ms').toBeLessThan(17);
	// Back on the clock, at 1 again (a third of the gap closes per check, so about a second; slower on a loaded host).
	await expect
		.poll(async () => {
			const lit = (await pairs(page, 4.5)).flat().filter((a) => a.state === 'running');
			return lit.length > 0 && lit.every((a) => a.off < 20 && a.rate === 1);
		})
		.toBe(true);
});

test('TV-22: pause pauses the pair; play resumes it from the clock, the same animations', async ({ page }) => {
	await open(page);
	await seek(page, 5);
	await page.waitForTimeout(300);
	// Tag the running animation, so the one that plays on after the pause is shown to be the same object.
	const wipe = cur(page).locator('.ly-wipe').first();
	await wipe.evaluate((w) => void (w.getAnimations()[0]!.id = 'tagged'));
	// The engine reads the clock once a check (CHECK_FPS), so the pause lands on the next one. The play does too, a check
	// behind the clock at most, and eases back over EASE_MS or a late check's gap (#4331, #4410): polled, not read at a
	// fixed 250 ms, which a busy runner catches mid-ease (#4458).
	const settled = (state: string) => async () =>
		(await pairs(page, 4.5)).flat().every((a) => a.state === state && (state === 'paused' || a.off < 50));
	await clock(page, (c) => c.pause());
	await expect.poll(settled('paused'), { timeout: 2_000 }).toBe(true);
	await clock(page, (c) => c.play());
	await expect.poll(settled('running'), { timeout: 2_000 }).toBe(true);
	expect(await wipe.evaluate((w) => w.getAnimations().map((a) => a.id))).toEqual(['tagged']);
});

test('TV-70, TV-73: no blur on any lyric part; no animation fills forwards, and a sung row leaves no layer', async ({
	page
}) => {
	await open(page);
	await seek(page, 3.6);
	await page.waitForTimeout(800);
	const parts = await page.evaluate(() =>
		[...document.querySelectorAll('[data-case="live"] :is(.ly, .ly-base, .ly-wipe, .ly-fill)')].map((el) => {
			const s = getComputedStyle(el);
			return {
				blur: s.textShadow !== 'none' || s.filter !== 'none',
				layer: s.willChange !== 'auto',
				fills: el.getAnimations().map((a) => (a.effect as KeyframeEffect).getTiming().fill)
			};
		})
	);
	expect(parts.length).toBeGreaterThan(0);
	expect(parts.some((p) => p.blur)).toBe(false);
	expect(parts.some((p) => p.layer)).toBe(false);
	expect(parts.flatMap((p) => p.fills).filter((f) => f === 'forwards' || f === 'both')).toEqual([]);
});

test('TV-25: between lines the instrumental row counts down once a second', async ({ page }) => {
	await open(page);
	await seek(page, 12.5);
	const count = page.locator(`${LIVE} .instrumental .count`);
	await expect(count).toHaveText('0:07');
	await expect(count).toHaveText('0:06', { timeout: 1500 });
});

// shortcut: the §8 traces (6× and 4× CPU) belong to a build, so they run on /tv once T-04 mounts the engine. On this
// dev server the stage with no engine at all already traces 179-360 ms long tasks: vite's, not the engine's.
// 04 §4 (TVS-28): one row wipes at a time, so a two-row line never adds a second wipe. Sampled through a one-row line,
// row 1 of a two-row line (row 2 waiting) and its row 2.
test('the live stage keeps the TV budget through every row: DOM under 800, at most 4 promoted layers', async ({
	page
}) => {
	await open(page);
	for (const at of [1.5, 5, 8]) {
		await seek(page, at);
		await page.waitForTimeout(300);
		expect(await tvBudget(page), `at ${at} s`).toEqual([]);
	}
});

// #5641: a line too wide for two TV-08 rows, in each script the owner saw it in, word- and line-timed (`WRAP_DOC`),
// built for the frame's text size. A row has one wipe, so a row the browser wraps lights all its lines at once: the
// build's widths must match what the browser draws. Paused a quarter and three fifths into each line: every row sits
// on one line, at most one is part-sung, every one before it is sung, and none is clipped.
const sungLines = (page: Page) =>
	page.evaluate(() => {
		const ly = document.querySelector('[data-case="live-wrap"] .ly[data-role="cur"]')!;
		return [...ly.querySelectorAll('.row')].map((row) => {
			const box = row.getBoundingClientRect();
			const range = document.createRange();
			range.selectNodeContents(row.querySelector('.ly-base')!);
			const sungTo = Math.min(row.querySelector('.ly-wipe')!.getBoundingClientRect().right, box.right) - box.left;
			const tops = new Map<number, [number, number]>();
			for (const r of range.getClientRects()) {
				const [l, rr] = tops.get(Math.round(r.top)) ?? [r.left, r.right];
				tops.set(Math.round(r.top), [Math.min(l, r.left), Math.max(rr, r.right)]);
			}
			return [...tops.values()].map(([l, r]) => {
				const share = (sungTo - (l - box.left)) / Math.max(r - l, 1);
				return Math.round(Math.min(1, Math.max(0, share)) * 100) / 100;
			});
		});
	});
test('#5641: every row sits on one line and wipes in turn, in every script', async ({ page }) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 960, height: 540 });
	const q = frameQuery({ frame: 'tv', phase: 'peak', reduceMotion: true, section: 'C11' });
	await page.goto(`${gallery.baseURL}/components/enc/frame?${q}&case=live-wrap`, { waitUntil: 'networkidle' });
	await page.waitForFunction(() => 'encWrapClock' in window);
	const failures: string[] = [];
	const held = async (s: number) => {
		await page.evaluate((s) => {
			const c = (window as never as { encWrapClock: Clock }).encWrapClock;
			c.seek(s);
			c.pause();
		}, s);
		// The fit reports after a frame's layout; then the held wipe is drawn where it stopped.
		await page.waitForTimeout(400);
		return sungLines(page);
	};
	for (const { name, start } of WRAP_LINES)
		for (const share of [0.25, 0.6]) {
			const rows = await held(start + WRAP_LINE_SEC * share);
			const wrapped = rows.filter((lines) => lines.length > 1);
			const flat = rows.flat();
			const partSung = flat.filter((s) => s > 0 && s < 1).length;
			// In reading order: sung, then the one being sung, then unsung; a row past its turn never rests unsung.
			const inOrder = flat.every((s, i) => i === 0 || s <= flat[i - 1]!);
			if (wrapped.length || partSung > 1 || !inOrder) failures.push(`${name} at ${share}: ${JSON.stringify(rows)}`);
			// TV-08: never clipped.
			const cut = await page
				.locator('[data-case="live-wrap"] .ly[data-role="cur"] .row')
				.evaluateAll((rs) => rs.some((r) => r.scrollWidth > r.clientWidth + 0.5));
			if (cut) failures.push(`${name} at ${share}: a row is cut off`);
			// Nor cut at the region's top or bottom (it hides its overflow).
			const out = await page.evaluate(() => {
				const box = document.querySelector('[data-case="live-wrap"] .lyrics')!.getBoundingClientRect();
				const text = document.createRange();
				text.selectNodeContents(document.querySelector('[data-case="live-wrap"] .ly[data-role="cur"]')!);
				const r = text.getBoundingClientRect();
				return Math.max(box.top - r.top, r.bottom - box.bottom);
			});
			if (out > 1) failures.push(`${name} at ${share}: the line is cut ${out.toFixed(1)} px at an edge`);
			expect(await tvBudget(page), `${name} at ${share}`).toEqual([]);
			// The wipe moves with the clock: 0.3 s on, more is sung (a row measured unrendered never moved).
			const later = (await held(start + WRAP_LINE_SEC * share + 0.3)).flat();
			if (!later.some((s, i) => s > (flat[i] ?? 0) + 0.01)) failures.push(`${name} at ${share}: the wipe stood still`);
			await page.evaluate(() => (window as never as { encWrapClock: Clock }).encWrapClock.play());
		}
	expect(failures).toEqual([]);
});
