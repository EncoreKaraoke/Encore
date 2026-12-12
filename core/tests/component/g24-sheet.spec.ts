// #5495: while you sing, the app's tabs stay with the mini-bar over them, and your song is a full-screen sheet the bar
// opens and ✕, the grab or a swipe down close. On the dev server with the fixture door: the bar's presence by turn
// state, the sheet's lyrics and icon row, open and close, and a pixel baseline of each. `G24_MOTION=<dir>` also films
// its open and close, for the PR.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { applyPalette, GIFEncoder, quantize } from '../playwright/world/motion-realtime';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { joinOverHttp } from '../playwright/world/join';
import { watchQuality, quality, formatFailures, setBigText } from '../parity/quality';
import { en } from '$lib/copy/en';
import type { LyricDoc } from '$lib/contract/state';

const MOTION = process.env.G24_MOTION;
// From core/, where every Playwright run starts.
const SNAPSHOT = 'tests/component/fixture-snapshot.ts';
const P390 = { width: 390, height: 844 };
const P320 = { width: 320, height: 640 };
const SHEET = '[data-turn-screen="singing"]';
const BAR = '[data-region="nowbar"]';
const s = en.turn.singing;

test.describe.configure({ mode: 'default' });
test.use({ serviceWorkers: 'block' });

let gallery: Gallery;
// A joined phone's cookie, so the (client) pages open past Join (as s03.spec); the page's data is still the fixture's.
let session: [string, string];
test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	process.env.ENCORE_FIXTURES = '1';
	gallery = await startGallery('/components/enc/frame');
	const context = await browser.newContext();
	await gallery.open(await context.newPage(), '/components/enc/frame', 'body');
	await context.close();
	session = (await joinOverHttp(gallery.baseURL, 'Sam')).cookie.split('=') as [string, string];
});
test.afterAll(async () => gallery?.stop());
test.afterEach(async ({ page }, info) => {
	if (info.status === info.expectedStatus) return;
	await info.attach('vite.log', { body: gallery?.log() ?? '' });
	await info.attach('page.txt', { body: page.url() });
});

// Every line the same, so the screen doesn't change with the clock: a line in Japanese with its romanization.
const LINE = { text: '夜空に星が光る', romanization: 'Yozora ni hoshi ga hikaru' };
function lyricDoc(): LyricDoc {
	const lines: LyricDoc['lines'] = [];
	for (let at = 0; at < 600_000; at += 4_000) {
		lines.push({ startMs: at, endMs: at + 3_600, ...LINE, words: [], part: null });
	}
	return { songId: 'fixture', version: 1, lines };
}

// The joined phone, past Join; the lyrics are this spec's own.
async function prepare(page: Page): Promise<void> {
	await page.context().addCookies([{ name: session[0], value: session[1], url: gallery.baseURL }]);
	await page.route('**/api/tv/turns/*/lyrics', (r) => r.fulfill({ json: { ok: true, data: lyricDoc() } }));
	await watchQuality(page);
}

/** `vite dev` has no socket, so one stands in: it sends the fixture door's own snapshot for the URL's `?at=` and
 *  `?state=` (the room the door builds, as a real core's hub would send it) and answers heartbeats. */
async function open(page: Page, url: string): Promise<void> {
	const q = new URL(url, gallery.baseURL).searchParams;
	const args = [SNAPSHOT, q.get('at') ?? 'theo', ...(q.get('state') ? [q.get('state')!] : [])];
	const room: unknown = JSON.parse(execFileSync('bun', args, { encoding: 'utf8' }));
	// The bar's tap is a client navigation to /turn: its data request carries the same room, so the guard keeps it.
	await page.route('**/turn/__data.json*', (r) => {
		const u = new URL(r.request().url());
		for (const [k, v] of q) u.searchParams.set(k, v);
		return r.continue({ url: u.toString() });
	});
	await page.routeWebSocket(/\/ws/, (ws) => {
		ws.send(JSON.stringify({ t: 'snapshot', epoch: 'g24', rev: 1, room }));
		ws.onMessage((m) => {
			const f = JSON.parse(String(m)) as { t: string; t0?: number };
			if (f.t === 'hb') ws.send(JSON.stringify({ t: 'hb', t0: f.t0, at: Date.now() }));
		});
	});
	await page.goto(gallery.baseURL + url);
	await page.locator('main').first().waitFor();
}

const end = (page: Page) => page.locator(BAR).getByRole('button', { name: en.room.playback.endSong });
/** The pill as the singer's mini-bar, by its name; any other pill opens the line. */
const mine = (page: Page) => page.locator(BAR).getByRole('button', { name: /^You're singing\./ });
const close = (page: Page) => page.locator(SHEET).getByRole('button', { name: en.state.close, exact: true });
/** The bar's handle, where focus goes back as the sheet closes. */
const handle = (page: Page) => page.locator(`${BAR} button.handle`);
const other = (page: Page) => page.locator(BAR).getByRole('button', { name: / Open the line$/ });

test.describe('the bar by turn state', () => {
	test.beforeEach(async ({ page }) => {
		await page.setViewportSize(P390);
		await prepare(page);
	});

	test('singing: the tabs stay, and the bar says so with the song, time left and End', async ({ page }) => {
		await open(page, '/?at=theo&state=singing');
		const bar = page.locator(BAR);
		await expect(mine(page)).toBeVisible();
		await expect(mine(page)).toHaveAccessibleName(/Valerie\s·\s\d+:\d\d left\.\sOpen the lyrics$/);
		await expect(end(page)).toBeVisible();
		await expect(bar.getByRole('navigation', { name: en.nav.label })).toBeVisible();
		// The page keeps room for the whole bar, the tabs included (C-NOW-02), so it covers no content.
		const h = (await bar.boundingBox())!.height;
		const room = await page.evaluate(() => {
			const probe = document.body.appendChild(document.createElement('div'));
			probe.style.height = 'var(--dock-h)';
			const px = probe.getBoundingClientRect().height;
			probe.remove();
			return px;
		});
		expect(room, '--dock-h').toBeGreaterThanOrEqual(Math.floor(h));
		await expect(bar).toHaveScreenshot('g24-bar-singing.png', {
			animations: 'disabled',
			mask: [bar.locator('.l2'), bar.locator('.prog')]
		});
	});

	test('after your song: the bar is the room again, no End', async ({ page }) => {
		await open(page, '/?at=theo&state=after-song');
		await expect(other(page)).toBeVisible();
		await expect(mine(page)).toHaveCount(0);
		await expect(end(page)).toHaveCount(0);
	});

	test("someone else's song: their name on the bar, no End", async ({ page }) => {
		await open(page, '/?at=theo');
		await expect(other(page)).toBeVisible();
		await expect(mine(page)).toHaveCount(0);
		await expect(end(page)).toHaveCount(0);
	});

	test('the sheet has no bar of its own', async ({ page }) => {
		await open(page, '/turn?at=theo&state=singing');
		await expect(page.locator(SHEET)).toBeVisible();
		await expect(page.locator(BAR)).toHaveCount(0);
	});

	test('End on the bar asks first', async ({ page }) => {
		await open(page, '/?at=theo&state=singing');
		await end(page).click();
		await expect(page.getByText(en.confirm.endSong.title)).toBeVisible();
		await expect(page.getByRole('button', { name: en.confirm.endSong.yes })).toBeVisible();
		await page.getByRole('button', { name: en.state.cancel, exact: true }).click();
		await expect(page.getByRole('button', { name: en.confirm.endSong.yes })).toHaveCount(0);
	});
});

test.describe('the sheet', () => {
	test.beforeEach(async ({ page }) => prepare(page));

	test('the lyrics fill it: the line, its romanization and the next line, over one icon row', async ({ page }) => {
		await page.setViewportSize(P390);
		await open(page, '/turn?at=theo&state=singing');
		const sheet = page.locator(SHEET);
		const lyrics = sheet.locator('.lyrics');
		await expect(lyrics.locator('.roman')).toHaveText(LINE.romanization);
		await expect(lyrics.locator('.next')).toHaveText(LINE.text);
		const box = (await lyrics.boundingBox())!;
		expect(box.height / P390.height, 'the lyrics take most of the height').toBeGreaterThan(0.45);
		const row = sheet.locator('[data-region="turn-controls"]');
		for (const name of [en.room.playback.endSong, s.keyGuide, en.room.playback.restart]) {
			await expect(row.getByRole('button', { name })).toBeVisible();
		}
		await expect(close(page)).toBeVisible();
		await expect(sheet.getByRole('button', { name: /^More for / })).toBeVisible();
		// The word wipe is a clipped copy of the line that runs for the line's length (§9, DL-BLD-105): not a fault.
		const q = (await quality(page, { surface: 'phone' })).filter((f) => !/span\.(wipe|lit)\b/.test(JSON.stringify(f)));
		expect(q, formatFailures(q)).toEqual([]);
		// The elapsed time ticks, and its text's width with it: a fixed box, so the mask's edge doesn't move.
		await page.addStyleTag({ content: '[data-mask="time"] { display: block; width: 8ch; overflow: hidden; }' });
		await expect(sheet).toHaveScreenshot('g24-sheet.png', {
			animations: 'disabled',
			mask: [lyrics.locator('.line'), sheet.locator('[data-mask="progress"]'), sheet.locator('[data-mask="time"]')]
		});
	});

	test('Report lyrics is in the ⋯ menu', async ({ page }) => {
		await page.setViewportSize(P390);
		await open(page, '/turn?at=theo&state=singing');
		await page.getByRole('button', { name: /^More for / }).click();
		await expect(page.getByRole('menuitem', { name: en.song.report.open })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('menuitem')).toHaveCount(0);
	});

	test('at 320 × 640 and 130 % text, the row and ✕ are on screen', async ({ page }) => {
		await page.setViewportSize(P320);
		await open(page, '/turn?at=theo&state=singing');
		await setBigText(page, true);
		await expect(page.locator(`${SHEET} [data-region="turn-controls"]`)).toBeInViewport({ ratio: 1 });
		await expect(close(page)).toBeInViewport({ ratio: 1 });
	});

	test('at 320 × 640 and 200 % text, the sheet scrolls to the row, and nothing overlaps', async ({ page }) => {
		await page.setViewportSize(P320);
		await open(page, '/turn?at=theo&state=singing');
		await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
		// ✕ is on screen as the sheet opens, with nothing scrolled: the singer can always leave.
		expect(await page.locator(SHEET).evaluate((e) => e.scrollTop), 'not scrolled').toBe(0);
		await expect(close(page)).toBeInViewport({ ratio: 1 });
		const row = page.locator(`${SHEET} [data-region="turn-controls"]`);
		await row.evaluate((e) => e.scrollIntoView({ block: 'center' }));
		await expect(row).toBeInViewport({ ratio: 1 });
		// Each part of the column in the flow (not the visually hidden status line) ends before the next starts.
		const gaps = await page.locator(`${SHEET} .bd > *`).evaluateAll((els) => {
			const parts = els.filter(
				(e) => getComputedStyle(e).position !== 'absolute' && e.getBoundingClientRect().height > 1
			);
			return parts.slice(1).map((e, i) => ({
				between: `${parts[i]!.className} / ${e.className}`,
				gap: e.getBoundingClientRect().top - parts[i]!.getBoundingClientRect().bottom
			}));
		});
		for (const g of gaps) expect(g.gap, g.between).toBeGreaterThanOrEqual(-0.5);
	});
});

test('the bar opens the sheet, and ✕ and a swipe down close it back to the tabs', async ({ page }) => {
	await page.setViewportSize(P390);
	await prepare(page);
	await open(page, '/?at=theo&state=singing');
	// Each move the sheet makes, as `useSheetMove` marks it on <html> for its view transition.
	await page.evaluate(() => {
		const w = window as unknown as { moves: string[] };
		w.moves = [];
		new MutationObserver(() => {
			const m = document.documentElement.dataset.sheetMove;
			if (m) w.moves.push(m);
		}).observe(document.documentElement, { attributeFilter: ['data-sheet-move'] });
	});
	const moves = () => page.evaluate(() => (window as unknown as { moves: string[] }).moves);

	await mine(page).click();
	await expect(page).toHaveURL(/\/turn$/);
	await expect(page.locator(SHEET)).toBeVisible();
	await close(page).click();
	await expect(page).not.toHaveURL(/\/turn/);
	await expect(mine(page)).toBeVisible();
	await expect(page.getByRole('navigation', { name: en.nav.label })).toBeVisible();
	// S-06 §6: focus goes back to the bar's handle, the sheet's opener, never the page's top.
	await expect(handle(page)).toBeFocused();

	// Again, closed by a drag down the head.
	await mine(page).click();
	await expect(page.locator(SHEET)).toBeVisible();
	// A touch, as c1b.spec's: the sheet follows a finger or a pen, never a mouse (C-SHT-04).
	await page.locator(`${SHEET} [data-region="turn-top"]`).evaluate(async (node) => {
		const y0 = node.getBoundingClientRect().top + 30;
		const at = (name: string, y: number) =>
			node.dispatchEvent(new PointerEvent(name, { pointerId: 12, pointerType: 'touch', clientY: y, bubbles: true }));
		at('pointerdown', y0);
		for (let i = 1; i <= 12; i++) {
			await new Promise((d) => setTimeout(d, 16));
			at('pointermove', y0 + i * 35);
		}
		at('pointerup', y0 + 420);
	});
	await expect(page).not.toHaveURL(/\/turn/);
	await expect(page.locator(SHEET)).toHaveCount(0);
	await expect(mine(page)).toBeVisible();
	await expect(handle(page)).toBeFocused();
	// It rose over the tabs and went back down into the bar, each time.
	await expect.poll(moves).toEqual(['rise', 'fall', 'rise', 'fall']);
});

test('reduced motion: the sheet opens and closes as a cut', async ({ browser }) => {
	const context = await browser.newContext({ viewport: P390, reducedMotion: 'reduce', serviceWorkers: 'block' });
	try {
		const page = await context.newPage();
		await prepare(page);
		await open(page, '/?at=theo&state=singing');
		await page.evaluate(() => {
			const w = window as unknown as { moved: boolean };
			w.moved = false;
			new MutationObserver(() => (w.moved = true)).observe(document.documentElement, {
				attributeFilter: ['data-sheet-move']
			});
		});
		await mine(page).click();
		await expect(page.locator(SHEET)).toBeVisible();
		await close(page).click();
		await expect(mine(page)).toBeVisible();
		await expect(handle(page)).toBeFocused();
		expect(await page.evaluate(() => (window as unknown as { moved: boolean }).moved)).toBe(false);
	} finally {
		await context.close();
	}
});

// ── `G24_MOTION=<dir>`: open and close filmed for the PR ─────────────────────────────────────────────────────
// The moves are view transitions, whose animations run on <html>'s pseudo-elements, out of captureMotion's reach
// (it catches an element's own). So this films them itself: each move paused as it starts and stepped through its
// time, one screenshot a step, and the sheet's offset read off the pseudo-element; then once more live, unpaused, with
// every painted frame's time and offset.

interface Sample {
	ms: number;
	/** How far the move has taken the sheet down, as a share of the screen's height (a swipe's is from where it was let go). */
	down: number;
}
type Pseudo = 'new' | 'old';

/** Pauses the next move's animations as they start; resolves to their duration once they have. */
async function catchMove(page: Page, go: () => Promise<unknown>): Promise<number> {
	await page.evaluate(() => {
		const w = window as unknown as { vt: Animation[] | null };
		w.vt = null;
		const look = () => {
			const a = document
				.getAnimations()
				.filter((x) => (x.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition'));
			if (!a.length) return void requestAnimationFrame(look);
			for (const x of a) x.pause();
			w.vt = a;
		};
		requestAnimationFrame(look);
	});
	await go();
	await page.waitForFunction(() => (window as unknown as { vt: Animation[] | null }).vt);
	return page.evaluate(() =>
		Math.max(
			...(window as unknown as { vt: Animation[] }).vt.map((a) => Number(a.effect!.getComputedTiming().duration))
		)
	);
}

/** Sets the caught move to `ms` and reads where the sheet is. */
const seek = (page: Page, ms: number, side: Pseudo) =>
	page.evaluate(
		([ms, side]) => {
			for (const a of (window as unknown as { vt: Animation[] }).vt) a.currentTime = ms;
			const tf = getComputedStyle(document.documentElement, `::view-transition-${side}(singing-sheet)`).transform;
			const m = new DOMMatrix(tf === 'none' ? undefined : tf);
			return m.f / innerHeight;
		},
		[ms, side] as const
	);

const finishMove = async (page: Page) => {
	await page.evaluate(() => {
		for (const a of (window as unknown as { vt: Animation[] }).vt) a.finish();
	});
	await page.waitForFunction(() => !document.documentElement.dataset.sheetMove);
};

/** Live, unpaused: each painted frame of the next move, its time and the sheet's offset. */
async function liveMove(page: Page, side: Pseudo, go: () => Promise<unknown>) {
	await page.evaluate((side) => {
		const w = window as unknown as { live: { t: number; down: number }[] | null };
		w.live = null;
		const frames: { t: number; down: number }[] = [];
		let marked = 0;
		const tick = (t: number) => {
			const on = document.documentElement.dataset.sheetMove;
			if (on) marked ||= t;
			// The frames the sheet's own animation is running in (the snapshots are taken before it starts).
			const running = document
				.getAnimations()
				.some((a) => (a.effect as KeyframeEffect | null)?.pseudoElement === `::view-transition-${side}(singing-sheet)`);
			if (running) {
				const tf = getComputedStyle(document.documentElement, `::view-transition-${side}(singing-sheet)`).transform;
				frames.push({ t, down: new DOMMatrix(tf === 'none' ? undefined : tf).f / innerHeight });
			}
			if (on || !marked) requestAnimationFrame(tick);
			else w.live = Object.assign(frames, { marked, ended: t });
		};
		requestAnimationFrame(tick);
	}, side);
	await go();
	await page.waitForFunction(() => (window as unknown as { live: unknown }).live);
	const { f, marked, ended } = await page.evaluate(() => {
		const live = (window as unknown as { live: { t: number; down: number }[] & { marked: number; ended: number } })
			.live;
		return { f: [...live], marked: live.marked, ended: live.ended };
	});
	const gaps = f.slice(1).map((x, i) => x.t - f[i]!.t);
	const median = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] ?? 0;
	return {
		/** From the move's mark (the tap's navigation starting) to the transition's end. */
		wholeMs: Math.round(ended - marked),
		frames: f.length,
		spanMs: Math.round(f.at(-1)!.t - f[0]!.t),
		medianFrameMs: Math.round(median * 10) / 10,
		longFrames: gaps.filter((g) => g > median * 1.5).length,
		from: Math.round(f[0]!.down * 100) / 100,
		to: Math.round(f.at(-1)!.down * 100) / 100
	};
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

/** The frames side by side at half size, for a look at the whole film at once. */
function stripOf(pngs: Buffer[]): Buffer {
	const imgs = pngs.map((p) => PNG.sync.read(p));
	const w = Math.floor(imgs[0]!.width / 2);
	const h = Math.floor(imgs[0]!.height / 2);
	const out = new PNG({ width: w * imgs.length, height: h });
	imgs.forEach((img, n) => {
		for (let y = 0; y < h; y++)
			for (let x = 0; x < w; x++) {
				const from = (y * 2 * img.width + x * 2) * 4;
				const to = (y * out.width + n * w + x) * 4;
				for (let c = 0; c < 4; c++) out.data[to + c] = img.data[from + c]!;
			}
	});
	return PNG.sync.write(out);
}

/** A swipe down the head by touch: `to` px in steps, held there (the finger still down) until `release` runs. */
const swipe = (page: Page, to: number) =>
	page.locator(`${SHEET} [data-region="turn-top"]`).evaluate(async (node, to) => {
		const y0 = node.getBoundingClientRect().top + 30;
		const at = (name: string, y: number) =>
			node.dispatchEvent(new PointerEvent(name, { pointerId: 13, pointerType: 'touch', clientY: y, bubbles: true }));
		at('pointerdown', y0);
		for (let y = 20; y <= to; y += 20) {
			await new Promise((d) => setTimeout(d, 16));
			at('pointermove', y0 + y);
		}
		(window as unknown as { release: () => void }).release = () => at('pointerup', y0 + to);
	}, to);
const release = (page: Page) => page.evaluate(() => (window as unknown as { release: () => void }).release());

test('motion: open from the bar, close by ✕ and by a swipe', async ({ browser }) => {
	test.skip(!MOTION, 'G24_MOTION=<dir> films it for review');
	test.setTimeout(180_000);
	const context = await browser.newContext({ viewport: P390, serviceWorkers: 'block' });
	try {
		const page = await context.newPage();
		await prepare(page);
		await open(page, '/?at=theo&state=singing');
		await mine(page).waitFor();
		const shot = () => page.screenshot({ caret: 'hide', animations: 'allow' });
		const STEP = 32;
		const HOLD = 700;
		const frames: { png: Buffer; delay: number }[] = [];
		const seeked: Record<string, Sample[]> = {};
		const film = async (name: string, side: Pseudo, go: () => Promise<unknown>) => {
			const ms = await catchMove(page, go);
			const samples: Sample[] = [];
			for (let t = 0; t <= ms; t += STEP / 2) {
				const down = await seek(page, t, side);
				samples.push({ ms: t, down: Math.round(down * 1000) / 1000 });
				if (t % STEP === 0) frames.push({ png: await shot(), delay: 30 });
			}
			samples.push({ ms, down: Math.round((await seek(page, ms, side)) * 1000) / 1000 });
			await finishMove(page);
			frames.push({ png: await shot(), delay: HOLD });
			seeked[name] = samples;
			return ms;
		};

		frames.push({ png: await shot(), delay: HOLD });
		const durations = {
			open: await film('open (bar tap)', 'new', () => mine(page).click()),
			closeX: await film('close (✕)', 'old', () => close(page).click())
		};
		await film('open again', 'new', () => mine(page).click());
		await swipe(page, 240);
		frames.push({ png: await shot(), delay: HOLD });
		const closeSwipe = await film('close (swipe, let go at 240 px)', 'old', () => release(page));

		// Live, three times each: the frames the browser painted.
		const live: Record<string, unknown[]> = { open: [], closeX: [], closeSwipe: [] };
		for (let i = 0; i < 3; i++) {
			live.open!.push(await liveMove(page, 'new', () => mine(page).click()));
			await expect(page.locator(SHEET)).toBeVisible();
			live.closeX!.push(await liveMove(page, 'old', () => close(page).click()));
			await expect(mine(page)).toBeVisible();
			await mine(page).click();
			await expect(page.locator(SHEET)).toBeVisible();
			await page.waitForFunction(() => !document.documentElement.dataset.sheetMove);
			await swipe(page, 240);
			live.closeSwipe!.push(await liveMove(page, 'old', () => release(page)));
			await expect(mine(page)).toBeVisible();
		}

		const dir = join(MOTION!, 'g24-sheet-open-close');
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, 'clip.gif'), gifOf(frames));
		writeFileSync(join(dir, 'filmstrip.png'), stripOf(frames.map((f) => f.png)));
		writeFileSync(
			join(dir, 'clip-slow4x.gif'),
			gifOf(frames.map((f) => ({ ...f, delay: f.delay === HOLD ? HOLD : f.delay * 4 })))
		);
		const metrics = {
			what: 'Bar tap: the sheet rises over the tabs. ✕: it goes back down into the bar. Swipe: it follows the finger, and from where it is let go it goes down; the tabs are under it as it falls.',
			token: 'ui',
			durationsMs: { ...durations, closeSwipe },
			seeked,
			live
		};
		writeFileSync(join(dir, 'metrics.json'), JSON.stringify(metrics, null, 2));
	} finally {
		await context.close();
	}
});
