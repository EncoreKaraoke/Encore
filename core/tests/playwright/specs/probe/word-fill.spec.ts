/*
 * THE WORD FILLS AS IT IS SUNG, on the new TV's T-04 (TV-21, docs/FRONTEND.md#the-tvs-lyric-engine-tvf-010).
 *
 * The sung line's wipe reaches each word's left edge at the word's start and its right edge at its end, read from the
 * song clock: paused half-way through a word it stands half-way, a pause holds it, a paused seek moves it at once, and
 * after a seek the wipe crosses the held word in the word's own time, never going back and in one solid sung colour.
 * The word times come from the lyrics document the TV itself loads.
 * `WORD_FILL_OUT=<dir>` writes frames of a held word at 1920 and 1280, which the GIFs are made from.
 */
import { mkdirSync } from 'node:fs';
import { test, expect, type World } from '../../world/fixtures';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { queueReady } from '../../world/actors';
import { saveWords } from '../../world/lyrics';
import { playedMedia } from '../../world/media';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';
import type { Page } from '@playwright/test';

const OUT = process.env.WORD_FILL_OUT;
if (OUT) mkdirSync(OUT, { recursive: true });

test.use({
	demoLibrary: [[...DEMO_LIBRARY, { file: 'lyric-fix-song.wav', seconds: 40, hz: [220, 330] }], { scope: 'test' }]
});

/** One-word rows among short ones, so some words last long enough for a wipe across them to show. */
const LINES = Array.from({ length: 45 }, (_, i) => ({
	text: ['Niiiiight', 'Hold the night', 'Sing it out loud tonight'][i % 3]!
}));
type Word = { word: string; start: number; end: number };

const CUR = 'main.scene[data-screen="T-04"] .ly[data-role="cur"]';

async function audit(page: Page, mediaId: string) {
	return (await (await page.request.get(`/api/audit/${mediaId}`)).json()).media;
}

/** Online, with its sound really running (openTv()'s soundOn resumes the real context): the song plays on the TV. */
async function soundRuns(tv: Page) {
	const scene = tv.locator('main.scene');
	await expect(scene).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
	await expect(scene).not.toHaveAttribute('data-screen', 'T-07', { timeout: 10_000 });
}

/** The host pastes the words, the room's nudge is 0 (D-44's 40 ms lead), and the song plays on the TV. */
async function stage(world: World) {
	await startFakeWorker(world, { seconds: 40 });
	const phone = await world.openPhone('P47Host');
	await world.becomeHost(phone);
	const track = await world.awaitDemoTrack('lyric-fix');
	expect((await phone.request.post('/api/process', { data: { mediaId: track.id } })).ok()).toBe(true);
	await expect.poll(async () => (await audit(phone, track.id))?.lyricsRef ?? null, { timeout: 60_000 }).not.toBeNull();
	const auto = (await audit(phone, track.id)).lyricsRef;
	const rev = (await audit(phone, track.id)).lyricsEditRev ?? 0;
	const pasted = await saveWords(phone.request, track.id, LINES, rev);
	expect(pasted.status(), await pasted.text()).toBe(200);
	await expect.poll(async () => (await audit(phone, track.id)).lyricsRef, { timeout: 30_000 }).not.toBe(auto);
	await phone.request.put('/api/room/settings', { data: { patch: { tvLyrics: { nudge: 0 } } } });
	const tv = await world.openTv();
	await soundRuns(tv);
	await queueReady(phone, track.title);
	await tv.locator(`${CUR} .row[data-live]`).first().waitFor({ timeout: 30_000 });
	const doc = await (await phone.request.get(`/media/${(await audit(phone, track.id)).lyricsRef}`)).json();
	// The longest word well inside the song: the held note a wipe across one word is for.
	const words = (doc.lines as { words?: Word[] }[]).flatMap((l) => l.words ?? []).filter((w) => w.start > 3);
	const held = words.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a));
	expect(held.end - held.start, 'a word long enough to read a wipe in').toBeGreaterThanOrEqual(0.4);
	return { phone, tv, held };
}

/** Where the wipe stands in `word` on the sung line now (as `crossing` reads it), or null with the word not on it. */
const fillOf = (tv: Page, word: string) =>
	tv.evaluate(
		([sel, text]) => {
			const rows = [...document.querySelectorAll<HTMLElement>(`${sel} .row`)].filter((r) =>
				r.querySelector('.ly-base')?.textContent?.includes(text)
			);
			const row = rows.find((r) => r.hasAttribute('data-live')) ?? rows[0];
			const base = row?.querySelector('.ly-base');
			const node = base?.firstChild;
			const wipe = row?.querySelector<HTMLElement>('.ly-wipe');
			if (!(node instanceof Text) || !wipe) return null;
			const i = node.data.indexOf(text);
			const range = document.createRange();
			range.setStart(node, i);
			range.setEnd(node, i + text.length);
			// In the row's own px: a line change glides the row in with a scale (#3684), which moves its words on
			// screen but not the wipe's `translateX`, so the screen boxes are scaled back first.
			const box = base!.getBoundingClientRect();
			const ly = row!.closest('.ly');
			const k = ly ? new DOMMatrix(getComputedStyle(ly).transform).a || 1 : 1;
			const r = range.getBoundingClientRect();
			const edge = box.width / k + new DOMMatrix(getComputedStyle(wipe).transform).m41;
			return (edge - (r.left - box.left) / k) / (r.width / k || 1);
		},
		[CUR, word] as const
	);

type Frame = { t: number; at: number; hue: string };

/** The held word's frames once the song is moved to just before it: each frame's `at` is where the wipe stands in
 *  the word (0 at its left edge, 1 at its right: the clip's edge is the row's width plus its `translateX`, against the
 *  word's own box in the row's text), until the line leaves or 30 frames after the word is sung. */
async function crossing(tv: Page, phone: Page, held: Word): Promise<Frame[]> {
	await tv.evaluate(
		([sel, text]) => {
			const w = window as unknown as { __frames: Frame[]; __over: boolean; __go: boolean };
			w.__frames = [];
			w.__over = false;
			w.__go = false;
			let after = 0;
			const tick = () => {
				const row = w.__go
					? [...document.querySelectorAll<HTMLElement>(`${sel} .row`)].find((r) =>
							r.querySelector('.ly-base')?.textContent?.includes(text)
						)
					: undefined;
				const base = row?.querySelector('.ly-base');
				const node = base?.firstChild;
				const wipe = row?.querySelector<HTMLElement>('.ly-wipe');
				const fill = row?.querySelector<HTMLElement>('.ly-fill');
				if (node instanceof Text && wipe && fill) {
					const i = node.data.indexOf(text);
					const range = document.createRange();
					range.setStart(node, i);
					range.setEnd(node, i + text.length);
					// In the row's own px, as `fillOf` reads it: the glide's scale moves the words, not the wipe.
					const box = base!.getBoundingClientRect();
					const ly = row!.closest('.ly');
					const k = ly ? new DOMMatrix(getComputedStyle(ly).transform).a || 1 : 1;
					const r = range.getBoundingClientRect();
					const edge = box.width / k + new DOMMatrix(getComputedStyle(wipe).transform).m41;
					const at = (edge - (r.left - box.left) / k) / (r.width / k || 1);
					w.__frames.push({ t: performance.now(), at, hue: getComputedStyle(fill).color });
					if (at >= 1) after++;
				}
				if ((w.__go && !row && w.__frames.length > 0) || after >= 30) w.__over = true;
				else requestAnimationFrame(tick);
			};
			requestAnimationFrame(tick);
		},
		[CUR, held.word] as const
	);
	// Into the lines before the held word's (the one-word lines are three apart), then played through it.
	await sendPlayerCommand(phone, { cmd: 'pause' });
	await sendPlayerCommand(phone, { cmd: 'seek', positionSec: held.start - 1.2 });
	await sendPlayerCommand(phone, { cmd: 'play' });
	// Counted once the TV's own song is there, so an earlier one-word line is never taken for the held one.
	await expect
		.poll(async () => (await playedMedia(tv)).some((m) => !m.paused && m.currentTime >= held.start - 1.5), {
			timeout: 10_000
		})
		.toBe(true);
	await tv.evaluate(() => void ((window as unknown as { __go: boolean }).__go = true));
	await expect
		.poll(() => tv.evaluate(() => (window as unknown as { __over: boolean }).__over), { timeout: 15_000 })
		.toBe(true);
	return tv.evaluate(() => (window as unknown as { __frames: Frame[] }).__frames);
}

test('P47 · a pause holds the wipe; the sung line reads once and wears no shadow or filter', async ({ world }) => {
	test.setTimeout(150_000);
	const { phone, tv } = await stage(world);
	await sendPlayerCommand(phone, { cmd: 'pause' });
	await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);
	const wipes = () =>
		tv.evaluate(
			(sel) => [...document.querySelectorAll(`${sel} .ly-wipe`)].map((w) => getComputedStyle(w).transform),
			CUR
		);
	// Paused: the clock does not move, so neither does the wipe.
	await tv.waitForTimeout(500);
	const still = await wipes();
	await tv.waitForTimeout(1_000);
	expect(await wipes(), 'the wipe holds while paused').toEqual(still);

	// The sung copy is paint only: the line reads once, from its base text (the wipe is aria-hidden).
	const line = (await tv.locator(`${CUR} .ly-base`).allTextContents()).join(' ');
	const cdp = await tv.context().newCDPSession(tv);
	const root = (await cdp.send('DOM.getDocument', { depth: -1 })).root.nodeId;
	const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root, selector: CUR });
	const { nodes } = await cdp.send('Accessibility.queryAXTree', { nodeId, role: 'StaticText' });
	expect(nodes.map((n) => n.name?.value ?? '').join(' '), 'the sung line reads once').toBe(line);
	// TV-70: no shadow or filter on the line, its base or its sung copy.
	const paint = await tv
		.locator(CUR)
		.evaluate((ly) =>
			[ly, ...ly.querySelectorAll('.ly-base, .ly-fill')].flatMap((el) => [
				getComputedStyle(el).textShadow,
				getComputedStyle(el).filter
			])
		);
	expect([...new Set(paint)], 'no shadow or filter on the sung line').toEqual(['none']);
});

test('P47 · paused half-way through a word the fill is half, and a paused seek moves it at once', async ({ world }) => {
	test.setTimeout(150_000);
	const { phone, tv, held } = await stage(world);
	await sendPlayerCommand(phone, { cmd: 'pause' });
	await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);
	const seekTo = (fraction: number) =>
		sendPlayerCommand(phone, { cmd: 'seek', positionSec: held.start + fraction * (held.end - held.start) });

	await seekTo(0.5);
	await expect.poll(() => fillOf(tv, held.word), { timeout: 10_000 }).toBeCloseTo(0.5, 1);
	const still = await fillOf(tv, held.word);
	await tv.waitForTimeout(1_000);
	expect(await fillOf(tv, held.word), 'the fill holds while paused').toBe(still);
	// Away into the lines before the held word's, and back further on: still paused, the fill is there at once and
	// stays, with nothing animating towards it.
	await sendPlayerCommand(phone, { cmd: 'seek', positionSec: held.start - 1.2 });
	await expect.poll(async () => (await fillOf(tv, held.word)) ?? 0, { timeout: 10_000 }).toBeLessThanOrEqual(0);
	await seekTo(0.75);
	await expect.poll(() => fillOf(tv, held.word), { timeout: 2_000, intervals: [50] }).toBeCloseTo(0.75, 1);
	const moved = await fillOf(tv, held.word);
	await tv.waitForTimeout(500);
	// Close, not equal: read mid-glide, the scale divided back out leaves float noise (1e-7); a moving wipe is 1e-1.
	expect(await fillOf(tv, held.word), 'nothing animates after a paused seek').toBeCloseTo(moved!, 3);
});

// #1572 and #1681 on the old TV: a finished word flashed blank, or turned white. On the new TV the sung colour is the
// wipe's copy: it crosses the word in the word's own time, only ever moves on, and keeps one solid colour.
test("P47 · after a seek the wipe crosses the held word in the word's time, only moving on, in one sung colour", async ({
	world
}) => {
	test.setTimeout(150_000);
	const { phone, tv, held } = await stage(world);
	const frames = await crossing(tv, phone, held);
	expect(
		frames.some((f) => f.at > 0 && f.at < 1),
		`frames inside the word (of ${frames.length})`
	).toBe(true);
	// The held word ends its one-word line, so the row can leave on the frame the wipe would reach 1 (#5749): the last
	// frame read is at the word's end, or within one frame's step across the word of it.
	const inside = frames.filter((f) => f.at > 0 && f.at < 1);
	const step = Math.max(...inside.slice(1).map((f, i) => f.at - inside[i]!.at));
	expect(
		frames.at(-1)!.at,
		`the wipe reaches the word's end (a frame's step ${step.toFixed(3)})`
	).toBeGreaterThanOrEqual(1 - step);
	const back = frames.filter((f, i) => i > 0 && f.at < frames[i - 1]!.at - 0.01);
	expect(back, `frames where the wipe went back (of ${frames.length})`).toEqual([]);
	// The middle half of the word takes half the word's time: the wipe is on the word's own start and end.
	const t25 = frames.find((f) => f.at >= 0.25)!.t;
	const t75 = frames.find((f) => f.at >= 0.75)!.t;
	const half = (held.end - held.start) / 2;
	console.log(`P47 middle half of "${held.word}" in ${Math.round(t75 - t25)} ms, ${Math.round(half * 1000)} ms due`);
	expect(Math.abs((t75 - t25) / 1000 - half), 'the middle half of the word in half its time').toBeLessThan(0.15);
	const hues = [...new Set(frames.map((f) => f.hue))];
	expect(hues, 'the sung copy keeps one colour').toHaveLength(1);
	expect(hues[0], 'the sung colour is solid').toMatch(/^rgb\(/);
});

/** GIF frames of the held word playing through at 1920 and 1280 (720p): as fast as screenshots come, in order. */
test('P47 frames · the held word at 1920 and 1280', async ({ world }) => {
	test.skip(!OUT, 'WORD_FILL_OUT unset');
	test.setTimeout(150_000);
	const { phone, tv, held } = await stage(world);
	for (const [width, height] of [
		[1920, 1080],
		[1280, 720]
	] as const) {
		await tv.setViewportSize({ width, height });
		await sendPlayerCommand(phone, { cmd: 'pause' });
		await sendPlayerCommand(phone, { cmd: 'seek', positionSec: Math.max(0, held.start - 1.2) });
		await sendPlayerCommand(phone, { cmd: 'play' });
		const end = Date.now() + 3_200;
		for (let n = 0; Date.now() < end; n++) {
			await tv.screenshot({ path: `${OUT}/${width}-${String(n).padStart(3, '0')}.png` });
		}
	}
});
