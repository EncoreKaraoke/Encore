// ENC-NGF-005 on the gallery (rules.md NG-059 § Swipe to add, NG-060; search.md §6). AT-F-08: a swipe right past 40 %
// adds, and the row then shows In the line and stops swiping. AT-F-09: a shorter one snaps back and adds nothing; a tap
// opens the song, a drag never does. AT-F-10: banned, in the line or offline, a row doesn't move. AT-F-11: the
// screen readers' Add adds in place. The first row peeks 56 px once, never under reduced motion. A shot per part.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { applyPalette, GIFEncoder, quantize } from '../playwright/world/motion-realtime';

/** `NGROW_MOTION=<dir>` also films the peek, a snap-back and an add, for the PR. */
const MOTION = process.env.NGROW_MOTION;

test.describe.configure({ mode: 'default' });

const PATH = '/components/enc/frame?frame=phone&section=NG-F-row';
const READY = '[data-part="offline"] [data-song-row]:last-child';
const SIZES = [
	[390, 844],
	[360, 780]
] as const;

let gallery: Gallery;
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), PATH, READY);
	await context.close();
});
test.afterAll(async () => gallery?.stop());

async function open(page: Page, width = 390, height = 844, still = true): Promise<void> {
	await page.emulateMedia({ reducedMotion: still ? 'reduce' : 'no-preference' });
	await page.setViewportSize({ width, height });
	await gallery.open(page, PATH, READY);
}

const list = (page: Page) => page.locator('[data-part="list"]');
const row = (page: Page, id: string) => page.locator(`[data-part="list"] [data-song-row="${id}"]`);
/** How far right the row's content is drawn, in px. */
const shift = (r: Locator) =>
	r.locator('.slide').evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41);

/** A mouse drag right across `share` of the row from its title, held down until `release` runs. */
async function drag(page: Page, r: Locator, share: number): Promise<() => Promise<void>> {
	const box = (await r.boundingBox())!;
	const y = box.y + box.height / 2;
	const x = box.x + box.width * 0.3;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x + box.width * share, y, { steps: 10 });
	return () => page.mouse.up();
}

test('AT-F-08: a swipe right past 40 % adds the song; the row shows In the line and no longer swipes', async ({
	page
}) => {
	await open(page);
	const r = row(page, 's2');
	const release = await drag(page, r, 0.5);
	// Mid-swipe the row follows the pointer and the cyan Add shows under it.
	expect(await shift(r)).toBeGreaterThan(150);
	await expect(r.locator('.reveal')).toHaveText('Add');
	await release();
	await expect(list(page)).toHaveAttribute('data-added', 's2');
	await expect(r).toHaveAttribute('data-status', 'inline');
	await expect(r.locator('.tag')).toHaveText('In the line');
	await expect(r.getByRole('button', { name: 'Add to the line' })).toHaveCount(0);
	await expect.poll(() => shift(r)).toBe(0);
	// The drag opened nothing, and the row is still now.
	await expect(list(page)).toHaveAttribute('data-opened', '');
	const again = await drag(page, r, 0.5);
	expect(await shift(r)).toBe(0);
	await again();
	await expect(list(page)).toHaveAttribute('data-added', 's2');
});

test('AT-F-09: a shorter swipe snaps back and adds nothing; a tap opens the song, a drag never does', async ({
	page
}) => {
	await open(page);
	const r = row(page, 's3');
	const release = await drag(page, r, 0.3);
	expect(await shift(r)).toBeGreaterThan(80);
	await release();
	await expect.poll(() => shift(r)).toBe(0);
	await expect(list(page)).toHaveAttribute('data-added', '');
	await expect(list(page)).toHaveAttribute('data-opened', '');
	await r.getByText('Mamma Mia').click();
	await expect(list(page)).toHaveAttribute('data-opened', 's3');
	// The ⋯ is the song menu's own button, 44 px, and opens no song.
	const more = row(page, 's4').getByRole('button', { name: 'Song menu' });
	await more.click();
	await expect(list(page)).toHaveAttribute('data-more', 's4');
	await expect(list(page)).toHaveAttribute('data-opened', 's3');
	const box = (await more.boundingBox())!;
	expect([Math.round(box.width), Math.round(box.height)]).toEqual([44, 44]);
});

test('a press the browser takes over past 40 % (pointercancel) snaps back and adds nothing', async ({ page }) => {
	await open(page);
	const r = row(page, 's2');
	const release = await drag(page, r, 0.5);
	expect(await shift(r)).toBeGreaterThan(150);
	// Chromium's mouse is pointer 1; the cancel is the browser's, as a system gesture's would be.
	await r.evaluate((el) => el.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, bubbles: true })));
	await release();
	await expect.poll(() => shift(r)).toBe(0);
	await expect(list(page)).toHaveAttribute('data-added', '');
	await expect(r).not.toHaveAttribute('data-status', 'inline');
});

test('a touch drag past 40 % adds the song, as the phone does it', async ({ browser }) => {
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
	try {
		const page = await context.newPage();
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await gallery.open(page, PATH, READY);
		const r = row(page, 's2');
		const box = (await r.boundingBox())!;
		const y = box.y + box.height / 2;
		const x = box.x + box.width * 0.3;
		const cdp = await context.newCDPSession(page);
		const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', px: number) =>
			cdp.send('Input.dispatchTouchEvent', {
				type,
				touchPoints: type === 'touchEnd' ? [] : [{ x: px, y, id: 1 }]
			});
		await touch('touchStart', x);
		for (let i = 1; i <= 10; i++) await touch('touchMove', x + (box.width * 0.5 * i) / 10);
		expect(await shift(r)).toBeGreaterThan(150);
		await touch('touchEnd', x);
		await expect(list(page)).toHaveAttribute('data-added', 's2');
		await expect(r).toHaveAttribute('data-status', 'inline');
		await expect(list(page)).toHaveAttribute('data-opened', '');
	} finally {
		await context.close();
	}
});

test('AT-F-10: a banned row and every row offline do not move, and show no Add', async ({ page }) => {
	await open(page);
	const banned = row(page, 's5');
	await expect(banned.locator('.tag')).toHaveText('banned here');
	await expect(banned.getByRole('button', { name: 'Add to the line' })).toHaveCount(0);
	let release = await drag(page, banned, 0.5);
	expect(await shift(banned)).toBe(0);
	await release();
	const offline = page.locator('[data-part="offline"] [data-song-row]').first();
	await expect(offline).toHaveAttribute('data-status', 'offline');
	await expect(page.locator('[data-part="offline"]').getByRole('button', { name: 'Add to the line' })).toHaveCount(0);
	release = await drag(page, offline, 0.5);
	expect(await shift(offline)).toBe(0);
	await release();
	await expect(list(page)).toHaveAttribute('data-added', '');
});

test('AT-F-11: the Add to the line button adds in place and keeps focus on the song', async ({ page }) => {
	await open(page);
	const r = row(page, 's1');
	const add = r.getByRole('button', { name: 'Add to the line' });
	await add.focus();
	// Hidden until focused, then it shows over the row.
	const box = (await add.boundingBox())!;
	expect(box.width).toBeGreaterThan(100);
	await page.keyboard.press('Enter');
	await expect(list(page)).toHaveAttribute('data-added', 's1');
	await expect(r.locator('.tag')).toHaveText('In the line');
	await expect(r.locator('.open')).toBeFocused();
	await expect(list(page)).toHaveAttribute('data-opened', '');
});

test('at 320 px a one-word title wider than the row breaks inside the row, which keeps its width', async ({ page }) => {
	await open(page, 320, 700);
	const r = row(page, 's1');
	const widths = () =>
		r.evaluate((el) => ({
			row: Math.round(el.getBoundingClientRect().width),
			slide: el.querySelector('.slide')!.scrollWidth,
			open: Math.round(el.querySelector('.open')!.getBoundingClientRect().width)
		}));
	const before = await widths();
	await r
		.locator('.tx > span')
		.first()
		.evaluate((el) => (el.textContent = 'Supercalifragilisticexpialidocious'.repeat(2)));
	const after = await widths();
	// The row keeps its width, and nothing in it is drawn past its edge.
	expect(after.row).toBe(before.row);
	expect(after.slide).toBeLessThanOrEqual(before.row);
	expect(after.open).toBeLessThanOrEqual(before.row);
});

test('the first row peeks 56 px once, then not again on that page', async ({ page }) => {
	await open(page, 390, 844, false);
	const first = row(page, 's1');
	// Sampled over time: out to 56 px within the peek's move, then back to rest.
	const samples: number[] = [];
	const t0 = Date.now();
	while (Date.now() - t0 < 2400) {
		samples.push(Math.round(await shift(first)));
		await page.waitForTimeout(80);
	}
	console.log(`peek samples (px, 80 ms apart): ${samples.join(' ')}`);
	expect(Math.max(...samples)).toBe(56);
	expect(samples.at(-1)).toBe(0);
	expect(await shift(row(page, 's2'))).toBe(0);
	await page.reload();
	await page.locator(READY).waitFor();
	await page.waitForTimeout(1500);
	expect(await shift(row(page, 's1'))).toBe(0);
});

test('under reduced motion the first row does not peek', async ({ page }) => {
	await open(page);
	await page.waitForTimeout(1500);
	expect(await shift(row(page, 's1'))).toBe(0);
});

for (const [w, h] of SIZES) {
	test(`every part matches its shot at ${w} px, mid-swipe included`, async ({ page }) => {
		await open(page, w, h);
		for (const id of ['list', 'offline']) {
			await expect(page.locator(`[data-part="${id}"]`)).toHaveScreenshot(`ng-song-row-${id}-${w}.png`, {
				animations: 'disabled'
			});
		}
		const release = await drag(page, row(page, 's2'), 0.3);
		await expect(row(page, 's2')).toHaveScreenshot(`ng-song-row-swipe-${w}.png`, { animations: 'disabled' });
		await release();
	});
}

// ── `NGROW_MOTION=<dir>`: the peek, a 30 % snap-back and a 50 % add, filmed at 390 for the PR ──────────────────────
// Each release is paused as its transitions start and stepped through their time, one screenshot a step, with the row's
// translateX and the reveal's width read at each; then once more live, unpaused, with every painted frame's values.

interface Pos {
	ms: number;
	/** The row content's translateX, px. */
	x: number;
	/** The cyan reveal's width, px; null once the row is in the line and has none. */
	reveal: number | null;
}

/** Where `id`'s row is drawn, read in the page. */
const posIn = (id: string) => {
	const r = document.querySelector(`[data-part="list"] [data-song-row="${id}"]`)!;
	const slide = r.querySelector<HTMLElement>('.slide')!;
	const reveal = r.querySelector<HTMLElement>('.reveal');
	return {
		x: Math.round(new DOMMatrixReadOnly(getComputedStyle(slide).transform).m41 * 10) / 10,
		reveal: reveal ? Math.round(reveal.getBoundingClientRect().width * 10) / 10 : null
	};
};

type FilmWindow = { vt: Animation[] | null; live: (Pos & { t: number })[] | null; pos: typeof posIn };
const rowMoves = (id: string) =>
	document.getAnimations().filter((a) => {
		const t = (a.effect as KeyframeEffect | null)?.target;
		return t instanceof Element && !!t.closest(`[data-song-row="${id}"]`);
	});

/** Pauses `id`'s row's transitions as `go` starts them; resolves to their duration. */
async function catchMove(page: Page, id: string, go: () => Promise<unknown>): Promise<number> {
	await page.evaluate(
		({ id, moves }) => {
			const w = window as unknown as FilmWindow;
			const find = new Function('id', `return (${moves})(id)`) as (id: string) => Animation[];
			w.vt = null;
			const look = () => {
				const a = find(id);
				if (!a.length) return void requestAnimationFrame(look);
				for (const x of a) x.pause();
				w.vt = a;
			};
			requestAnimationFrame(look);
		},
		{ id, moves: rowMoves.toString() }
	);
	await go();
	await page.waitForFunction(() => (window as unknown as FilmWindow).vt);
	return page.evaluate(() =>
		Math.max(...(window as unknown as FilmWindow).vt!.map((a) => Number(a.effect!.getComputedTiming().duration)))
	);
}

/** Live, unpaused: each painted frame of `id`'s row from `go` until its transitions end. */
async function liveMove(page: Page, id: string, go: () => Promise<unknown>) {
	await page.evaluate(
		({ id, moves, pos }) => {
			const w = window as unknown as FilmWindow;
			const find = new Function('id', `return (${moves})(id)`) as (id: string) => Animation[];
			const at = new Function('id', `return (${pos})(id)`) as (id: string) => Omit<Pos, 'ms'>;
			w.live = null;
			const frames: (Pos & { t: number })[] = [];
			const tick = (t: number) => {
				const running = find(id).some((a) => a.playState === 'running');
				if (running) frames.push({ t, ms: 0, ...at(id) });
				if (running || !frames.length) requestAnimationFrame(tick);
				else {
					frames.push({ t, ms: 0, ...at(id) });
					w.live = frames.map((f) => ({ ...f, ms: Math.round(f.t - frames[0]!.t) }));
				}
			};
			requestAnimationFrame(tick);
		},
		{ id, moves: rowMoves.toString(), pos: posIn.toString() }
	);
	await go();
	await page.waitForFunction(() => (window as unknown as FilmWindow).live);
	return (await page.evaluate(() => (window as unknown as FilmWindow).live!)).map(({ ms, x, reveal }) => ({
		ms,
		x,
		reveal
	}));
}

function gifOf(frames: { png: Buffer; delay: number }[]): Buffer {
	const gif = GIFEncoder();
	for (const f of frames) {
		const img = PNG.sync.read(f.png);
		const rgba = new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.length);
		const palette = quantize(rgba, 256);
		gif.writeFrame(applyPalette(rgba, palette), img.width, img.height, { palette, delay: f.delay });
	}
	gif.finish();
	return Buffer.from(gif.bytes());
}

/** Every `every`th frame stacked top to bottom, for a look at the whole film at once. */
function stripOf(pngs: Buffer[], every: number): Buffer {
	const imgs = pngs.filter((_, i) => i % every === 0 || i === pngs.length - 1).map((p) => PNG.sync.read(p));
	const w = imgs[0]!.width;
	const h = imgs[0]!.height;
	const out = new PNG({ width: w, height: h * imgs.length });
	imgs.forEach((img, n) => PNG.bitblt(img, out, 0, 0, w, Math.min(h, img.height), 0, n * h));
	return PNG.sync.write(out);
}

test('motion: the peek, a 30 % swipe that snaps back and a 50 % swipe that adds', async ({ browser }) => {
	test.skip(!MOTION, 'NGROW_MOTION=<dir> films it for review');
	test.setTimeout(180_000);
	const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
	try {
		const page = await context.newPage();
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		await gallery.open(page, PATH, READY);
		const part = list(page);
		const shot = () => part.screenshot({ caret: 'hide', animations: 'allow' });
		const STEP = 32;
		const HOLD = 700;
		const frames: { png: Buffer; delay: number }[] = [];
		const pos = (id: string) => page.evaluate(posIn, id);

		// The peek, live: a frame every ~80 ms while the first row goes out 56 px and back.
		const peek: Pos[] = [];
		const t0 = Date.now();
		while (Date.now() - t0 < 2400) {
			peek.push({ ms: Date.now() - t0, ...(await pos('s1')) });
			frames.push({ png: await shot(), delay: 80 });
			await page.waitForTimeout(40);
		}

		const seeked: Record<string, Pos[]> = {};
		const film = async (name: string, id: string, share: number) => {
			const release = await drag(page, row(page, id), share);
			frames.push({ png: await shot(), delay: HOLD });
			const ms = await catchMove(page, id, release);
			const samples: Pos[] = [];
			for (let t = 0; t <= ms; t += STEP / 2) {
				await page.evaluate((t) => {
					for (const a of (window as unknown as FilmWindow).vt!) a.currentTime = t;
				}, t);
				samples.push({ ms: t, ...(await pos(id)) });
				if (t % STEP === 0) frames.push({ png: await shot(), delay: 40 });
			}
			await page.evaluate(() => {
				for (const a of (window as unknown as FilmWindow).vt!) a.finish();
			});
			samples.push({ ms, ...(await pos(id)) });
			frames.push({ png: await shot(), delay: HOLD });
			seeked[name] = samples;
			return ms;
		};
		const snapMs = await film('snap-back (30 %)', 's3', 0.3);
		await expect(part).toHaveAttribute('data-added', '');
		const addMs = await film('add (50 %)', 's2', 0.5);
		await expect(row(page, 's2')).toHaveAttribute('data-status', 'inline');

		// Live, painted frames: a fresh page each time, so the add has a row to add.
		const live: Record<string, Pos[]> = {};
		await page.reload();
		await page.locator(READY).waitFor();
		live['snap-back (30 %)'] = await liveMove(page, 's3', await drag(page, row(page, 's3'), 0.3));
		live['add (50 %)'] = await liveMove(page, 's4', await drag(page, row(page, 's4'), 0.5));

		const dir = join(MOTION!, 'ng-song-row-swipe-390');
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, 'clip.gif'), gifOf(frames));
		const pngs = frames.map((f) => f.png);
		writeFileSync(join(dir, 'filmstrip.png'), stripOf(pngs, 6));
		const metrics = {
			what: 'The first row peeks 56 px and back; a 30 % swipe is let go and the row eases back with nothing added; a 50 % swipe is let go and the song is added: the row eases back and reads In the line.',
			token: 'ui',
			durationsMs: { snapBack: snapMs, add: addMs },
			peek,
			seeked,
			live
		};
		writeFileSync(join(dir, 'metrics.json'), JSON.stringify(metrics, null, 2));
	} finally {
		await context.close();
	}
});
