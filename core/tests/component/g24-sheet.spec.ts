// #5495: while you sing, the app's tabs stay with the mini-bar over them, and your song is a full-screen sheet the bar
// opens and ✕, the grab, a swipe down or Back close. Opened from the bar it is an overlay of the page (#5515). On the
// dev server with the fixture door: the bar's presence by turn state, the sheet's lyrics and icon row, open and close,
// and a pixel baseline of each. `G24_MOTION=<dir>` also films its open and close, for the PR.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { applyPalette, GIFEncoder, quantize } from '../playwright/world/motion-realtime';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { joinOverHttp } from '../playwright/world/join';
import { blockingFaces } from './faces';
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

/** In the page: which animations are the sheet's own moves (Singing's rise, a CSS animation on its <main>, and the
 *  overlay's fall, a Svelte outro on its wrapper), and how far down the sheet's top is, as a share of the screen's
 *  height (1 once it has gone). */
interface SheetWindow {
	sheetMove: (a: Animation) => boolean;
	sheetDown: () => number;
}
function sheetHelpers(): void {
	const w = window as unknown as SheetWindow;
	const OVERLAY = '[data-region="singing-overlay"]';
	w.sheetMove = (a) => {
		const t = (a.effect as KeyframeEffect | null)?.target;
		if (!t?.closest(OVERLAY)) return false;
		return a instanceof CSSAnimation ? a.animationName === 'singing-rise' : t.matches(OVERLAY);
	};
	w.sheetDown = () => {
		const m = document.querySelector(`${OVERLAY} main`);
		return m ? Math.min(1, m.getBoundingClientRect().top / innerHeight) : 1;
	};
}

// The joined phone, past Join; the lyrics are this spec's own.
async function prepare(page: Page): Promise<void> {
	await page.addInitScript(sheetHelpers);
	await page.context().addCookies([{ name: session[0], value: session[1], url: gallery.baseURL }]);
	await page.route('**/api/tv/turns/*/lyrics', (r) => r.fulfill({ json: { ok: true, data: lyricDoc() } }));
	await blockingFaces(page);
	await watchQuality(page);
}

/** `vite dev` has no socket, so one stands in: it sends the fixture door's own snapshot for the URL's `?at=` and
 *  `?state=` (the room the door builds, as a real core's hub would send it) and answers heartbeats. Resolves to a
 *  `restage(at, state?)` that sends the room of another fixture state, as the stage moving on. */
async function open(page: Page, url: string): Promise<(at: string, state?: string) => void> {
	const q = new URL(url, gallery.baseURL).searchParams;
	const roomOf = (at: string, state: string | null): unknown =>
		JSON.parse(execFileSync('bun', [SNAPSHOT, at, ...(state ? [state] : [])], { encoding: 'utf8' }));
	const room = roomOf(q.get('at') ?? 'theo', q.get('state'));
	let socket: { send: (m: string) => void } | null = null;
	let rev = 1;
	await page.routeWebSocket(/\/ws/, (ws) => {
		socket = ws;
		ws.send(JSON.stringify({ t: 'snapshot', epoch: 'g24', rev: 1, room }));
		ws.onMessage((m) => {
			const f = JSON.parse(String(m)) as { t: string; t0?: number };
			if (f.t === 'hb') ws.send(JSON.stringify({ t: 'hb', t0: f.t0, at: Date.now() }));
		});
	});
	await page.goto(gallery.baseURL + url);
	await page.locator('main').first().waitFor();
	return (at, state) =>
		socket?.send(JSON.stringify({ t: 'snapshot', epoch: 'g24', rev: ++rev, room: roomOf(at, state ?? null) }));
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

/** What is drawn at height `y`: the sheet, or (above its edge) the page under it. By the boxes, as the page is inert
 *  under the sheet, so it takes no hit test. */
const groundAt = (page: Page, y: number) =>
	page.evaluate((y) => {
		const sheet = document.querySelector('[data-region="singing-overlay"] main')?.getBoundingClientRect();
		if (sheet && sheet.top <= y) return 'sheet';
		const under = document.querySelector('.page')?.getBoundingClientRect();
		return under && under.top <= y && under.bottom > y ? 'page' : 'none';
	}, y);

test('the bar opens the sheet over the page; ✕, Back and a swipe close it into the bar', async ({ page }) => {
	await page.setViewportSize(P390);
	await prepare(page);
	await open(page, '/?at=theo&state=singing');
	const url = page.url();

	// #5515: an overlay of the page, on a shallow entry: the URL stays, and the page is still under it.
	await mine(page).click();
	await expect(page.locator(SHEET)).toBeVisible();
	expect(page.url()).toBe(url);
	await expect(page.locator('.page')).toHaveAttribute('inert', '');
	await close(page).click();
	await expect(page.locator(SHEET)).toHaveCount(0);
	await expect(mine(page)).toBeVisible();
	await expect(page.getByRole('navigation', { name: en.nav.label })).toBeVisible();
	// S-06 §6: focus goes back to the bar's handle, the sheet's opener, never the page's top.
	await expect(handle(page)).toBeFocused();

	// The browser's Back is the overlay's entry, and closes it the same way.
	await mine(page).click();
	await expect(page.locator(SHEET)).toBeVisible();
	await page.goBack();
	await expect(page.locator(SHEET)).toHaveCount(0);
	expect(page.url()).toBe(url);
	await expect(handle(page)).toBeFocused();

	// Again, by a drag down the head (a touch, as c1b.spec's: never a mouse, C-SHT-04). With the finger still down,
	// the page and its tabs are what is under the sheet, not a blank ground.
	await mine(page).click();
	await expect(page.locator(SHEET)).toBeVisible();
	await expect.poll(() => groundAt(page, 200)).toBe('sheet');
	await swipe(page, 420);
	expect(await groundAt(page, 200)).toBe('page');
	await release(page);
	await expect(page.locator(SHEET)).toHaveCount(0);
	await expect(mine(page)).toBeVisible();
	await expect(handle(page)).toBeFocused();
});

test("Forward onto the sheet's entry after your song left the stage: the page, live", async ({ page }) => {
	await page.setViewportSize(P390);
	await prepare(page);
	const restage = await open(page, '/you?at=theo&state=singing');
	await mine(page).click();
	await expect(page.locator(SHEET)).toBeVisible();
	await close(page).click();
	await expect(page.locator(SHEET)).toHaveCount(0);
	// Someone else's song on stage now: nothing of Sam's is left to show on that entry.
	restage('theo');
	await expect(other(page)).toBeVisible();
	await page.goForward();
	await expect(page.locator(SHEET)).toHaveCount(0);
	await expect(page.locator('.page')).not.toHaveAttribute('inert', '');
	await expect(page.locator(BAR)).not.toHaveAttribute('inert', '');
	await other(page).click();
	await expect(page.locator(SHEET)).toHaveCount(0);
});

test('#4980 (DL-BLD-194): the report stays open over the after-song; closing it, one Back leaves the after-song', async ({
	page
}) => {
	await page.setViewportSize(P390);
	await prepare(page);
	const restage = await open(page, '/?at=theo&state=singing');
	const url = page.url();
	await mine(page).click();
	await page
		.locator(SHEET)
		.getByRole('button', { name: /^More for / })
		.click();
	await page.getByRole('menuitem', { name: en.song.report.open }).click();
	const report = page.getByRole('dialog', { name: en.song.report.title });
	await expect(report).toBeVisible();
	await report.getByRole('textbox').fill('the second verse is early');
	// Sam's song leaves the stage under the sheet: the after-song shows, and the half-typed note is still there.
	restage('theo');
	await expect(page.locator('[data-turn-screen="after"]')).toBeVisible();
	await expect(report).toBeVisible();
	await expect(report.getByRole('textbox')).toHaveValue('the second verse is early');
	// Closing it takes its entry back; then one Back leaves the after-song for the page.
	await report.getByRole('button', { name: en.state.close, exact: true }).click();
	await expect(report).toHaveCount(0);
	await expect(page.locator('[data-turn-screen="after"]')).toBeVisible();
	await page.goBack();
	await expect(page.locator('[data-turn-screen="after"]')).toHaveCount(0);
	expect(page.url()).toBe(url);
});

test('reduced motion: the sheet opens and closes as a cut', async ({ browser }) => {
	const context = await browser.newContext({ viewport: P390, reducedMotion: 'reduce', serviceWorkers: 'block' });
	try {
		const page = await context.newPage();
		await prepare(page);
		await open(page, '/?at=theo&state=singing');
		// Any move of the sheet's that takes time, from here on.
		await page.evaluate(() => {
			const w = window as unknown as SheetWindow & { moved: number };
			w.moved = 0;
			const look = () => {
				for (const a of document.getAnimations())
					if (w.sheetMove(a)) w.moved = Math.max(w.moved, Number(a.effect!.getComputedTiming().duration));
				requestAnimationFrame(look);
			};
			requestAnimationFrame(look);
		});
		await mine(page).click();
		await expect(page.locator(SHEET)).toBeVisible();
		await close(page).click();
		await expect(page.locator(SHEET)).toHaveCount(0);
		await expect(mine(page)).toBeVisible();
		await expect(handle(page)).toBeFocused();
		expect(await page.evaluate(() => (window as unknown as { moved: number }).moved)).toBe(0);
	} finally {
		await context.close();
	}
});

// ── `G24_MOTION=<dir>`: open and close filmed for the PR ─────────────────────────────────────────────────────
// Each move paused as it starts and stepped through its time, one screenshot a step, and the sheet's top read off its
// <main>; then once more live, unpaused, with every painted frame's time and offset.

interface Sample {
	ms: number;
	/** How far down the sheet's top is, as a share of the screen's height (a swipe's fall starts where it was let go). */
	down: number;
}

/** Pauses the next move's animations as they start; resolves to their duration once they have. */
async function catchMove(page: Page, go: () => Promise<unknown>): Promise<number> {
	await page.evaluate(() => {
		const w = window as unknown as SheetWindow & { vt: Animation[] | null };
		w.vt = null;
		const look = () => {
			const a = document.getAnimations().filter((x) => w.sheetMove(x));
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
const seek = (page: Page, ms: number) =>
	page.evaluate((ms) => {
		const w = window as unknown as SheetWindow & { vt: Animation[] };
		for (const a of w.vt) a.currentTime = ms;
		return w.sheetDown();
	}, ms);

const finishMove = (page: Page) =>
	page.evaluate(() => {
		for (const a of (window as unknown as { vt: Animation[] }).vt) a.finish();
	});

/** Live, unpaused: each painted frame of the next move, its time and the sheet's offset. */
async function liveMove(page: Page, go: () => Promise<unknown>) {
	await page.evaluate(() => {
		const w = window as unknown as SheetWindow & { live: { t: number; down: number }[] | null };
		w.live = null;
		const frames: { t: number; down: number }[] = [];
		const tick = (t: number) => {
			const running = document.getAnimations().some((a) => w.sheetMove(a) && a.playState === 'running');
			if (running) frames.push({ t, down: w.sheetDown() });
			if (running || !frames.length) requestAnimationFrame(tick);
			else w.live = frames;
		};
		requestAnimationFrame(tick);
	});
	await go();
	await page.waitForFunction(() => (window as unknown as { live: unknown }).live);
	const f = await page.evaluate(() => (window as unknown as { live: { t: number; down: number }[] }).live);
	const gaps = f.slice(1).map((x, i) => x.t - f[i]!.t);
	const median = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] ?? 0;
	return {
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

/** The browser's Back, as the film's `go`: the overlay's entry popped. */
const back = (page: Page) => page.evaluate(() => history.back());

test('motion: open from the bar, close by ✕, by Back and by a swipe', async ({ browser }) => {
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
		const film = async (name: string, go: () => Promise<unknown>) => {
			const ms = await catchMove(page, go);
			const samples: Sample[] = [];
			for (let t = 0; t <= ms; t += STEP / 2) {
				const down = await seek(page, t);
				samples.push({ ms: t, down: Math.round(down * 1000) / 1000 });
				if (t % STEP === 0) frames.push({ png: await shot(), delay: 30 });
			}
			samples.push({ ms, down: Math.round((await seek(page, ms)) * 1000) / 1000 });
			await finishMove(page);
			frames.push({ png: await shot(), delay: HOLD });
			seeked[name] = samples;
			return ms;
		};
		const shown = () => expect(page.locator(SHEET)).toBeVisible();
		const gone = () => expect(page.locator(SHEET)).toHaveCount(0);

		frames.push({ png: await shot(), delay: HOLD });
		const open1 = await film('open (bar tap)', () => mine(page).click());
		const closeX = await film('close (✕)', () => close(page).click());
		await gone();
		await film('open again', () => mine(page).click());
		const closeBack = await film('close (Back)', () => back(page));
		await gone();
		await film('open a third time', () => mine(page).click());
		// Mid-swipe, the finger still down: the page and its tabs under the sheet.
		await swipe(page, 480);
		frames.push({ png: await shot(), delay: HOLD * 2 });
		const groundMidSwipe = await groundAt(page, 200);
		const closeSwipe = await film('close (swipe, let go at 480 px)', () => release(page));
		await gone();

		// Live, three times each: the frames the browser painted. Each close waits for the rise to end, but one: Back
		// pressed while it still rises falls from where it stood, all the way.
		const settled = () =>
			page.waitForFunction(
				() => !document.getAnimations().some((a) => (window as unknown as SheetWindow).sheetMove(a))
			);
		const live: Record<string, unknown[]> = { open: [], closeX: [], closeBack: [], backMidRise: [], closeSwipe: [] };
		for (let i = 0; i < 3; i++) {
			live.open!.push(await liveMove(page, () => mine(page).click()));
			await shown();
			live.closeX!.push(await liveMove(page, () => close(page).click()));
			await gone();
			await mine(page).click();
			await settled();
			live.closeBack!.push(await liveMove(page, () => back(page)));
			await gone();
			await mine(page).click();
			await shown();
			live.backMidRise!.push(await liveMove(page, () => back(page)));
			await gone();
			await mine(page).click();
			await settled();
			await swipe(page, 240);
			live.closeSwipe!.push(await liveMove(page, () => release(page)));
			await gone();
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
			what: 'Bar tap: the sheet rises over the page and its tabs, an overlay of the page. ✕ and Back: it goes back down into the bar. Swipe: it follows the finger with the page and its tabs under it, and from where it is let go it goes down.',
			token: 'ui',
			durationsMs: { open: open1, closeX, closeBack, closeSwipe },
			groundMidSwipe,
			seeked,
			live
		};
		writeFileSync(join(dir, 'metrics.json'), JSON.stringify(metrics, null, 2));
	} finally {
		await context.close();
	}
});
