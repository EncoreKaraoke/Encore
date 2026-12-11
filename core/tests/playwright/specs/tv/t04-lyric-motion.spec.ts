// #3678: T-04's lyrics in motion, sampled every frame while the fixture song plays (a still frame hides both bugs).
// A line starts with none of it lit: its wipe was in px of the row measured one line ahead at the dim size, so the
// sung line started a third or more lit and the wipe ran behind the words. And a line change glides the stack up
// (each kept row's own transform, running in the first frame of the change) instead of jumping it in one frame;
// under reduced motion it jumps.
import type { Browser } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { TV_VIEWPORT } from '../../world/tv';
import { soundOn } from '../../world/tv-room';
import { resumeStageAudio, serveAudio, tone } from '../../world/audio';

test.use({ coreEnv: { ENCORE_FIXTURES: '1' } });

const STAGE = 'main.scene[data-screen="T-04"]';
const WAV = tone({ seconds: 240, hz: [440], rate: 22050 });

/** At each of the next `n` line changes: the new line's lit share in its first frame with a wipe, and whether it
 *  had a transform animation of its own running in the frame of the change. */
type Change = {
	text: string;
	lit: number | null;
	glide: boolean;
	rows: number;
	/** The least lit share of any of its rows, in any frame while it was the sung line, after that row was wiped
	 *  through (95% or more); null when none fell back. */
	fell: number | null;
};

async function changes(browser: Browser, baseURL: string, reduced: boolean, n: number): Promise<Change[]> {
	const ctx = await browser.newContext({
		baseURL,
		viewport: TV_VIEWPORT,
		deviceScaleFactor: 1,
		reducedMotion: reduced ? 'reduce' : 'no-preference'
	});
	const page = await ctx.newPage();
	await page.addInitScript(soundOn);
	await page.route('**/media/fixture/stage.wav', (r) => serveAudio(r, WAV));
	await page.goto('/tv?ui=next&at=theo&reactions=0');
	await expect(page.locator(`${STAGE} .ly[data-role="cur"]`)).toBeVisible();
	await resumeStageAudio(page);
	const out = await page.evaluate(
		(n) =>
			new Promise<Change[]>((done) => {
				const stack = document.querySelector(`[data-screen="T-04"] .lyrics`)!;
				const seen: Change[] = [];
				let was: Element | null = stack.querySelector('.ly[data-role="cur"]');
				let open: Change | null = null;
				const lit = (cur: Element) => {
					const row = cur.querySelector<HTMLElement>('.row');
					const wipe = row?.querySelector<HTMLElement>('.ly-wipe');
					if (!row || !wipe?.getAnimations().length) return null;
					// The laid-out width, not the drawn one: the glide scales the line, the wipe's shift is in its own px.
					const width = row.offsetWidth;
					return width ? (width + new DOMMatrixReadOnly(getComputedStyle(wipe).transform).m41) / width : null;
				};
				// A row's lit share by its wipe's place, pair or rest style.
				const rowLit = (row: HTMLElement) => {
					const wipe = row.querySelector<HTMLElement>('.ly-wipe');
					const width = row.offsetWidth;
					if (!wipe || !width) return 0;
					return (width + new DOMMatrixReadOnly(getComputedStyle(wipe).transform).m41) / width;
				};
				let peaked: boolean[] = [];
				const gliding = (cur: Element) =>
					cur
						.getAnimations()
						.some((a) => a.playState === 'running' && !!(a.effect as KeyframeEffect).getKeyframes()[0]?.transform);
				let frames = 0;
				const tap = () => {
					const cur = stack.querySelector('.ly[data-role="cur"]');
					if (cur && cur !== was) {
						was = cur;
						frames = 0;
						peaked = [];
						const rows = cur.querySelectorAll('.row').length;
						const text = cur.querySelector('.ly-base')?.textContent ?? '';
						open = { text, lit: null, glide: false, rows, fell: null };
						seen.push(open);
					}
					// Every frame up to the change: a row wiped through stays so while its line is the sung one.
					if (cur && open)
						cur.querySelectorAll<HTMLElement>('.row').forEach((row, i) => {
							const v = rowLit(row);
							if (v >= 0.95) peaked[i] = true;
							else if (peaked[i]) open!.fell = Math.min(open!.fell ?? 1, v);
						});
					// The glide starts after the change's layout, before its paint: seen from the next frame's callback.
					if (cur && open && frames++ < 3) open.glide ||= gliding(cur);
					if (cur && open && open.lit === null) open.lit = lit(cur);
					const settled = seen.length === n && open?.lit !== null && frames >= 3;
					if (seen.length > n || settled) return done(seen.slice(0, n));
					requestAnimationFrame(tap);
				};
				requestAnimationFrame(tap);
				setTimeout(() => done(seen), 20_000);
			}),
		n
	);
	await ctx.close();
	return out;
}

test('#3678: each sung line starts unlit, and the stack glides to it', async ({ world, browser }) => {
	test.setTimeout(60_000);
	const seen = await changes(browser, world.baseURL, false, 3);
	expect(seen, 'three line changes in 20 s of the fixture song').toHaveLength(3);
	for (const c of seen) {
		expect(c.lit, `"${c.text}" lit at its start`).not.toBeNull();
		expect(c.lit!, `"${c.text}" lit at its start`).toBeLessThan(0.05);
		expect(c.glide, `"${c.text}" glides in the frame of its change`).toBe(true);
	}
	// Each line sung through to the next change, a two-row one among them: no row wiped through falls back unlit.
	const sung = seen.slice(0, -1);
	expect(
		sung.some((c) => c.rows === 2),
		'a two-row line sung through'
	).toBe(true);
	for (const c of sung) expect(c.fell, `"${c.text}": a passed row in a frame before the change`).toBeNull();
});

// #3796: a resize snaps. The glide is stretched 20x so the resize surely lands inside one; from the region's first frame
// at the new size, no row glides and the sung line draws at its laid-out width.
test('#3796: a panel resize mid-glide ends the glide at once', async ({ world, browser }) => {
	test.setTimeout(60_000);
	const ctx = await browser.newContext({
		baseURL: world.baseURL,
		viewport: { width: 1920, height: 1080 },
		deviceScaleFactor: 1,
		reducedMotion: 'no-preference'
	});
	const page = await ctx.newPage();
	await page.addInitScript(soundOn);
	await page.addInitScript(() => {
		const animate = Element.prototype.animate;
		Element.prototype.animate = function (frames, opts) {
			const slow = this.matches('.ly') && typeof opts === 'object' && typeof opts.duration === 'number';
			return animate.call(this, frames, slow ? { ...opts, duration: (opts.duration as number) * 20 } : opts);
		};
	});
	await page.route('**/media/fixture/stage.wav', (r) => serveAudio(r, WAV));
	await page.goto('/tv?ui=next&at=theo&reactions=0');
	await expect(page.locator(`${STAGE} .ly[data-role="cur"]`)).toBeVisible();
	await resumeStageAudio(page);
	const region = page.locator(`${STAGE} .lyrics`);
	await region.evaluate(
		(el) =>
			new Promise<void>((done) => {
				const tap = () =>
					[...el.children].some((r) => r.getAnimations().length) ? done() : requestAnimationFrame(tap);
				tap();
			})
	);
	type Frame = { glides: boolean; drawn: number };
	await region.evaluate((el) => {
		const wide = el.clientWidth;
		const cur = el.querySelector<HTMLElement>('.ly[data-role="cur"]')!;
		const out: Frame[] = [];
		(window as unknown as { afterResize: Promise<Frame[]> }).afterResize = new Promise((done) => {
			// Ten frames at the new size, ended early by a line change (whose glide is the right one).
			const read = () => {
				if (el.querySelector('.ly[data-role="cur"]') !== cur || out.length >= 10) return done(out);
				const glides = [...el.children].some((r) => r.getAnimations().length);
				out.push({ glides, drawn: cur.getBoundingClientRect().width / cur.offsetWidth });
				requestAnimationFrame(read);
			};
			// The stage snaps in its ResizeObserver, after rAF and before paint (#5434); made after it, this one runs after it
			// in that frame, so the first read is what the frame paints.
			const ro = new ResizeObserver(() => {
				if (el.clientWidth === wide) return;
				ro.disconnect();
				read();
			});
			ro.observe(el);
		});
	});
	await page.setViewportSize({ width: 1280, height: 720 });
	const after = await page.evaluate(() => (window as unknown as { afterResize: Promise<Frame[]> }).afterResize);
	await ctx.close();
	expect(after.length, 'frames at the new size before the next line change').toBeGreaterThan(0);
	for (const f of after) {
		expect(f.glides, 'a row glides after the resize').toBe(false);
		expect(f.drawn, 'the sung line drawn / laid-out width').toBeCloseTo(1, 2);
	}
});

test('#3678: under reduced motion the stack moves at once', async ({ world, browser }) => {
	test.setTimeout(60_000);
	const seen = await changes(browser, world.baseURL, true, 1);
	expect(seen).toHaveLength(1);
	expect(seen[0]!.glide).toBe(false);
});
