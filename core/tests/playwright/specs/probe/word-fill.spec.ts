/*
 * THE WORD FILLS AS IT IS SUNG (proposal 47, #1515, docs/FRONTEND.md#the-lyrics-reel).
 *
 * On the TV, the word being sung fills left to right between its own start and end, read from the playback clock:
 * half-way through a word the fill is half, a pause holds it, a seek moves it at once, and Reduce Motion keeps
 * today's flat word. The word times come from the lyrics document the TV itself loads. `WORD_FILL_OUT=<dir>` writes
 * frames of a held word at 1920 (motion and reduced motion), which the GIFs are made from.
 */
import { mkdirSync } from 'node:fs';
import { test, expect, type World } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { DEMO_LIBRARY } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { queueReady } from '../../world/actors';
import { sendPlayerCommand, serverPlayback } from './audio-probe-support';
import type { Page } from '@playwright/test';

const OUT = process.env.WORD_FILL_OUT;
if (OUT) mkdirSync(OUT, { recursive: true });

test.use({
	demoLibrary: [[...DEMO_LIBRARY, { file: 'lyric-fix-song.wav', seconds: 40, hz: [220, 330] }], { scope: 'test' }]
});

/** One-word rows among short ones, so some words last long enough for a fill to show. */
const LINES = Array.from({ length: 45 }, (_, i) => ({
	text: ['Niiiiight', 'Hold the night', 'Sing it out loud tonight'][i % 3]!
}));
type Word = { word: string; start: number; end: number };

async function audit(page: Page, mediaId: string) {
	return (await (await page.request.get(`/api/audit/${mediaId}`)).json()).media;
}

/** The host pastes the words, the room goes word-level with no lead, and the song plays on a TV. */
async function stage(world: World, reducedMotion: 'reduce' | 'no-preference') {
	await startFakeWorker(world, { seconds: 40 });
	const phone = await world.openPhone('P47Host');
	await world.becomeHost(phone);
	const track = await world.awaitDemoTrack('lyric-fix');
	expect((await phone.request.post('/api/process', { data: { mediaId: track.id } })).ok()).toBe(true);
	await expect.poll(async () => (await audit(phone, track.id))?.lyricsRef ?? null, { timeout: 60_000 }).not.toBeNull();
	const auto = (await audit(phone, track.id)).lyricsRef;
	const rev = (await audit(phone, track.id)).lyricsEditRev ?? 0;
	const pasted = await phone.request.post('/api/admin/library/lyrics-edit', {
		data: { mediaId: track.id, rev, lines: LINES }
	});
	expect(pasted.status(), await pasted.text()).toBe(200);
	await expect.poll(async () => (await audit(phone, track.id)).lyricsRef, { timeout: 30_000 }).not.toBe(auto);
	await phone.request.put('/api/room/settings', { data: { patch: { lyricsHighlight: 'word', lyricsLeadMs: 0 } } });
	await queueReady(phone, track.title);
	const tv = await world.openTv();
	await tv.emulateMedia({ reducedMotion });
	await tv.locator(SEL.tvConnected).waitFor({ state: 'attached' });
	await tv.mouse.click(960, 540);
	await tv.locator('.lyrics .row.current .word.active').first().waitFor({ timeout: 30_000 });
	const doc = await (await phone.request.get(`/media/${(await audit(phone, track.id)).lyricsRef}`)).json();
	// The longest word well inside the song: the held note a fill is for.
	const words = (doc.lines as { words?: Word[] }[]).flatMap((l) => l.words ?? []).filter((w) => w.start > 3);
	const held = words.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a));
	expect(held.end - held.start, 'a word long enough to read a fill in').toBeGreaterThanOrEqual(0.4);
	return { phone, tv, held };
}

const activeWord = (tv: Page) => tv.locator('.lyrics .row.current .word.active');
const fillOf = (tv: Page) => activeWord(tv).evaluate((el) => Number((el as HTMLElement).style.getPropertyValue('--p')));

test('P47 · half-way through a word the fill is half, a pause holds it, a seek moves it, and only that word fills', async ({
	world
}) => {
	test.setTimeout(150_000);
	const { phone, tv, held } = await stage(world, 'no-preference');
	await sendPlayerCommand(phone, { cmd: 'pause' });
	await expect.poll(async () => (await serverPlayback(world.baseURL)).state.isPlaying).toBe(false);
	const seekTo = (fraction: number) =>
		sendPlayerCommand(phone, { cmd: 'seek', positionSec: held.start + fraction * (held.end - held.start) });

	await seekTo(0.5);
	await expect(activeWord(tv)).toContainText(held.word);
	await expect.poll(() => fillOf(tv)).toBeCloseTo(0.5, 1);
	// Paused: the TV clock does not move, so neither does the fill.
	const still = await fillOf(tv);
	await tv.waitForTimeout(1_000);
	expect(await fillOf(tv), 'the fill holds while paused').toBe(still);
	// A seek moves the fill at once, with nothing animating towards it. Away and back: the TV skips a seek of under
	// 1.5 s from where it stands (p4-transport), so a step inside the word would not reach it.
	await sendPlayerCommand(phone, { cmd: 'seek', positionSec: Math.max(0, held.start - 3) });
	await expect(activeWord(tv)).not.toContainText(held.word);
	await seekTo(0.75);
	await expect(activeWord(tv)).toContainText(held.word);
	await expect.poll(() => fillOf(tv)).toBeCloseTo(0.75, 1);

	// The fill is a sung copy of the word over it, clipped to the sung part; the word under it keeps the same edge and
	// shadow as its neighbours, and no filter (#1775).
	const paint = await activeWord(tv).evaluate((el) => {
		const cs = getComputedStyle(el);
		const after = getComputedStyle(el, '::after');
		const next = el.parentElement?.querySelector('.word:not(.active):not(.done)');
		const ns = next ? getComputedStyle(next) : null;
		return {
			copy: after.content,
			clip: after.clipPath,
			p: Number((el as HTMLElement).style.getPropertyValue('--p')),
			filter: cs.filter,
			edge: [cs.getPropertyValue('-webkit-text-stroke-color'), cs.textShadow, cs.color],
			neighbour: ns && [ns.getPropertyValue('-webkit-text-stroke-color'), ns.textShadow, ns.color]
		};
	});
	// The clip's right inset is the unsung part, `(1 - --p)` of the word, so a clip that ignores `--p` fails here.
	const right = Number(/inset\(\s*\S+\s+(?:calc\()?(-?[\d.]+)%/.exec(paint.clip)?.[1]);
	expect(right, `the clip's right inset, from ${paint.clip}`).toBeCloseTo((1 - paint.p) * 100, 0);
	// The copy is paint only: the word's accessible text is its own, once (#1824).
	const cdp = await tv.context().newCDPSession(tv);
	await cdp.send('DOM.getDocument', { depth: -1 });
	const { nodeId } = await cdp.send('DOM.querySelector', {
		nodeId: (await cdp.send('DOM.getDocument')).root.nodeId,
		selector: '.lyrics .row.current .word.active'
	});
	const { nodes } = await cdp.send('Accessibility.queryAXTree', { nodeId, role: 'StaticText' });
	expect(
		nodes.map((n) => n.name?.value),
		'the active word reads once'
	).toEqual([held.word]);
	expect(paint.copy, 'the active word paints a sung copy of itself, with empty alt text').toBe(`"${held.word}" / ""`);
	expect(paint.filter, 'no filter on the filling word').toBe('none');
	if (paint.neighbour)
		expect(paint.edge, 'the same outline, shadow and ink as an unsung word').toEqual(paint.neighbour);
	// Only the active word carries the fill: every other word has no `--p` and no copy.
	const others = await tv.evaluate(() =>
		[...document.querySelectorAll('.lyrics .word:not(.active)')].map((el) => ({
			p: (el as HTMLElement).style.getPropertyValue('--p'),
			copy: getComputedStyle(el, '::after').content
		}))
	);
	expect(others.filter((o) => o.p !== '' || o.copy !== 'none')).toEqual([]);
});

test('P47 · Reduce Motion keeps the flat word: no fill, the stroke and the colour as today', async ({ world }) => {
	test.setTimeout(150_000);
	const { phone, tv, held } = await stage(world, 'reduce');
	await sendPlayerCommand(phone, { cmd: 'pause' });
	await sendPlayerCommand(phone, { cmd: 'seek', positionSec: (held.start + held.end) / 2 });
	await expect(activeWord(tv)).toContainText(held.word);
	const paint = await activeWord(tv).evaluate((el) => {
		const cs = getComputedStyle(el);
		return {
			copy: getComputedStyle(el, '::after').content,
			color: cs.color,
			stroke: cs.getPropertyValue('-webkit-text-stroke-width')
		};
	});
	expect(paint.copy).toBe('none');
	expect(paint.color).not.toBe('rgba(0, 0, 0, 0)');
	expect(paint.stroke).not.toBe('0px');
});

/** Paused a third of the way into the held word. Away and back, as above: the TV skips a seek of under 1.5 s. */
async function pausedInHeld(tv: Page, phone: Page, held: Word) {
	await sendPlayerCommand(phone, { cmd: 'pause' });
	await sendPlayerCommand(phone, { cmd: 'seek', positionSec: Math.max(0, held.start - 3) });
	await expect(activeWord(tv)).not.toContainText(held.word);
	await sendPlayerCommand(phone, { cmd: 'seek', positionSec: held.start + 0.3 * (held.end - held.start) });
	await expect(activeWord(tv)).toContainText(held.word);
}

/** Every frame's paint of the held word in the sung row, from inside it until it leaves the row (the next line) or
 *  has been sung for 30 frames. */
async function sampleFinish(tv: Page, phone: Page, held: Word) {
	await pausedInHeld(tv, phone, held);
	await tv.evaluate((text) => {
		const w = window as unknown as {
			__frames: { done: boolean; ink: number; stroke: string; edge: string; hue: string }[];
			__over: boolean;
		};
		w.__frames = [];
		w.__over = false;
		const alpha = (c: string) => (c === 'transparent' ? 0 : Number(/rgba\([^)]*,\s*([\d.]+)\)/.exec(c)?.[1] ?? 1));
		const tick = () => {
			const el = [...document.querySelectorAll('.lyrics .row.current .word')].find(
				(e) => e.textContent?.trim() === text
			);
			if (el) {
				const cs = getComputedStyle(el);
				const after = getComputedStyle(el, '::after');
				const copy = after.content !== 'none';
				w.__frames.push({
					done: el.classList.contains('done'),
					// What the glyphs show: the sung copy while it paints, else their own ink.
					ink: copy ? alpha(after.color) : alpha(cs.getPropertyValue('-webkit-text-fill-color')),
					stroke: cs.getPropertyValue('-webkit-text-stroke-width'),
					// The outline and shadow the word shows, which must not change at the hand-off (#1775).
					edge: `${cs.getPropertyValue('-webkit-text-stroke-color')} | ${cs.textShadow} | ${cs.filter}`,
					// The colour they show: the sung copy's while it paints, else their own (#1681).
					hue: copy ? after.color : cs.color
				});
			}
			const sung = w.__frames.filter((f) => f.done).length;
			if ((!el && sung > 0) || sung >= 30) w.__over = true;
			else requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	}, held.word);
	await sendPlayerCommand(phone, { cmd: 'play' });
	await expect
		.poll(() => tv.evaluate(() => (window as unknown as { __over: boolean }).__over), { timeout: 15_000 })
		.toBe(true);
	return tv.evaluate(() => {
		const w = window as unknown as {
			__frames: { done: boolean; ink: number; stroke: string; edge: string; hue: string }[];
		};
		return { frames: w.__frames };
	});
}

// #1572: a finished word turned blank for a moment. Its fill went at once and its ink faded back in from transparent,
// with the outline popping back in the same frame. #1775: the filling word wore a different edge, cross-faded at the
// finish. The hand-off has to keep the glyphs lit and the outline and shadow exactly as they were.
for (const motion of ['no-preference', 'reduce'] as const) {
	test(`P47 · a finished word keeps its fill colour with no flash: lit ink, the same outline (${motion})`, async ({
		world
	}) => {
		test.setTimeout(150_000);
		const { phone, tv, held } = await stage(world, motion);
		const { frames } = await sampleFinish(tv, phone, held);
		expect([...new Set(frames.map((f) => f.edge))], 'the outline and shadow hold through the finish').toHaveLength(1);
		expect(
			frames.some((f) => !f.done),
			'frames before the finish'
		).toBe(true);
		expect(
			frames.some((f) => f.done),
			'frames after it'
		).toBe(true);
		const dim = frames.filter((f) => f.ink < 0.95);
		expect(dim, `frames where the word's ink dimmed (of ${frames.length})`).toEqual([]);
		expect([...new Set(frames.map((f) => f.stroke))], 'the outline keeps its width through the finish').toHaveLength(1);
		// #1681: once sung it stays the colour it was filled in, rather than turning white.
		const filled = frames.find((f) => !f.done)?.hue;
		expect(frames.at(-1)?.hue, 'the sung word keeps its fill colour').toBe(filled);
	});
}

// #1681: a sung line keeps its sung colour as it passes; it never flashes white on its way to the dim past ink.
test('P47 · a sung line passes in its sung colour, never white', async ({ world }) => {
	test.setTimeout(150_000);
	const { phone, tv, held } = await stage(world, 'no-preference');
	await pausedInHeld(tv, phone, held);
	await tv.evaluate(() => {
		const w = window as unknown as { __inks: string[]; __done: boolean };
		w.__inks = [];
		w.__done = false;
		const row = document.querySelector('.lyrics .row.current')!;
		const tick = () => {
			if (row.classList.contains('past')) w.__inks.push(getComputedStyle(row).color);
			if (w.__inks.length >= 30) w.__done = true;
			else requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	});
	await sendPlayerCommand(phone, { cmd: 'play' });
	await expect
		.poll(() => tv.evaluate(() => (window as unknown as { __done: boolean }).__done), { timeout: 15_000 })
		.toBe(true);
	const inks = await tv.evaluate(() => (window as unknown as { __inks: string[] }).__inks);
	const white = inks.filter((c) => rgbOf(c).every((v) => v >= 230));
	expect(white, `frames where the passing line was white (of ${inks.length})`).toEqual([]);
	// Owner ruling: a sung line stays fully lit as it passes, in the one colour it was sung in, never dimmed.
	expect([...new Set(inks)], 'the passing line keeps one ink').toHaveLength(1);
	expect(alphaOf(inks[0]!), `the passed line's ink, ${inks[0]}`).toBe(1);
});

/** A computed colour's r, g, b on 0-255, from `rgb()`/`rgba()` or the `color(srgb …)` a `color-mix()` computes to. */
const rgbOf = (c: string) => {
	const n = (c.match(/[\d.]+/g) ?? []).map(Number).slice(0, 3);
	return c.startsWith('color(') ? n.map((v) => v * 255) : n;
};
/** A computed colour's alpha: the fourth number of `rgba()` or after the `/` of `color(srgb …)`, else 1. */
const alphaOf = (c: string) => Number((c.match(/[\d.]+/g) ?? [])[3] ?? 1);

// #1681 review: in a duet each past line keeps its own part's colour across a handoff, never the current line's. In
// line mode the duet also has lines with no part (`part` is written only where diarization is sure): those keep the
// singer's colour, not whichever part is singing now.
const DUETS = [
	{ mode: 'word', parts: ['A', 'B'] },
	{ mode: 'line', parts: ['A', 'B', undefined] }
] as const;
for (const { mode, parts } of DUETS) {
	test(`P47 · in a duet, past lines keep their own part colour across a handoff (${mode})`, async ({ world }) => {
		test.setTimeout(150_000);
		const { phone, tv } = await stage(world, 'no-preference');
		const partOf = (i: number) => parts[i % parts.length];
		// The pasted words carry no parts, so the TV's copy of the lyrics gets them, cycling through `parts`. On the
		// context, which also sees what the TV's service worker fetches.
		let doc: { lines: { part?: string; words?: Word[] }[] } | undefined;
		await tv.context().route(
			(url) => url.pathname.startsWith('/media/') && url.pathname.endsWith('.json'),
			async (route) => {
				const res = await route.fetch();
				const body = await res.json();
				if (Array.isArray(body?.lines))
					body.lines.forEach((l: { part?: string }, i: number) => {
						const p = partOf(i);
						if (p) l.part = p;
						else delete l.part;
					});
				doc ??= body;
				await route.fulfill({ response: res, json: body });
			}
		);
		if (mode === 'line')
			await phone.request.put('/api/room/settings', { data: { patch: { lyricsHighlight: 'line' } } });
		// The TV keeps its lyrics offline, so the reload has to miss its caches to reach the route.
		await tv.evaluate(async () => {
			for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
			for (const k of await caches.keys()) await caches.delete(k);
		});
		await tv.reload();
		await tv.mouse.click(960, 540);
		await tv.locator(`.lyrics.hl-${mode} .row.current`).first().waitFor({ timeout: 30_000 });
		expect(
			doc?.lines.some((l) => l.part),
			'the TV loaded the lyrics with duet parts'
		).toBe(true);
		// Well into the song, then playing: every row's ink, settled 600 ms after each of the next three line changes,
		// so every handoff in the cycle is crossed.
		const start = doc!.lines[12]?.words?.[0]?.start ?? 10;
		await sendPlayerCommand(phone, { cmd: 'pause' });
		await sendPlayerCommand(phone, { cmd: 'seek', positionSec: start });
		await tv.waitForTimeout(800);
		await tv.evaluate(() => {
			const w = window as unknown as { __snaps: { at: number; inks: string[] }[] };
			w.__snaps = [];
			const rows = () => [...document.querySelectorAll('.lyrics .row')];
			let at = rows().findIndex((r) => r.classList.contains('current'));
			let since = 0;
			const tick = (t: number) => {
				const now = rows().findIndex((r) => r.classList.contains('current'));
				if (now !== at) [at, since] = [now, t];
				else if (since && t - since > 600) {
					w.__snaps.push({ at, inks: rows().map((r) => getComputedStyle(r).color) });
					since = 0;
				}
				if (w.__snaps.length < 3) requestAnimationFrame(tick);
			};
			requestAnimationFrame(tick);
		});
		await sendPlayerCommand(phone, { cmd: 'play' });
		await expect
			.poll(() => tv.evaluate(() => (window as unknown as { __snaps: unknown[] }).__snaps.length), { timeout: 15_000 })
			.toBe(3);
		const snaps = await tv.evaluate(() => (window as unknown as { __snaps: { at: number; inks: string[] }[] }).__snaps);
		const [a] = snaps;
		expect(
			snaps.map((s) => s.at),
			'the samples are consecutive lines'
		).toEqual([a!.at, a!.at + 1, a!.at + 2]);
		for (let i = a!.at - 4; i < a!.at; i++) {
			const label = `past line ${i} (part ${partOf(i) ?? 'none'})`;
			for (const s of snaps.slice(1)) expect(s.inks[i], `${label} changed colour at a handoff`).toBe(a!.inks[i]);
			expect(
				rgbOf(a!.inks[i]!).every((v) => v >= 230),
				`${label} is white, not in its part`
			).toBe(false);
			expect(alphaOf(a!.inks[i]!), `${label} stays fully lit, ${a!.inks[i]}`).toBe(1);
		}
		expect(new Set(a!.inks.slice(a!.at - 4, a!.at)).size, 'the two parts stay in different colours').toBeGreaterThan(1);
	});
}

/** Frames of a word's finish at 1920 with the page's transitions slowed 10x, so each one shows. */
test('P47 frames · a word finishing at 1920, slowed 10x', async ({ world }) => {
	test.skip(!OUT, 'WORD_FILL_OUT unset');
	test.setTimeout(150_000);
	const { phone, tv, held } = await stage(world, 'no-preference');
	await tv.setViewportSize({ width: 1920, height: 1080 });
	await pausedInHeld(tv, phone, held);
	await tv.waitForTimeout(1_000); // the reel's glide to the seek settles before the clip is measured
	const cdp = await tv.context().newCDPSession(tv);
	await cdp.send('Animation.enable');
	await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.1 });
	await sendPlayerCommand(phone, { cmd: 'play' });
	// One fixed band around the word, so every frame has the same frame of reference.
	const box = (await activeWord(tv).boundingBox())!;
	const clip = { x: 0, y: Math.max(0, box.y - 60), width: 1920, height: box.height + 120 };
	const end = Date.now() + 4_000;
	for (let n = 0; Date.now() < end; n++) {
		await tv.screenshot({ clip, path: `${OUT}/finish-${String(n).padStart(3, '0')}.png` });
	}
});

/** GIF frames of the held word playing through at 1920 and 1280 (720p): as fast as screenshots come, in order. */
for (const motion of ['no-preference', 'reduce'] as const) {
	test(`P47 frames · the held word at 1920 and 1280 (${motion})`, async ({ world }) => {
		test.skip(!OUT, 'WORD_FILL_OUT unset');
		test.setTimeout(150_000);
		const { phone, tv, held } = await stage(world, motion);
		for (const [width, height] of [
			[1920, 1080],
			[1280, 720]
		] as const) {
			await tv.setViewportSize({ width, height });
			await sendPlayerCommand(phone, { cmd: 'pause' });
			await sendPlayerCommand(phone, { cmd: 'seek', positionSec: Math.max(0, held.start - 1.2) });
			await tv.waitForTimeout(500);
			await sendPlayerCommand(phone, { cmd: 'play' });
			const end = Date.now() + 3_200;
			for (let n = 0; Date.now() < end; n++) {
				await tv.screenshot({ path: `${OUT}/${width}-${motion}-${String(n).padStart(3, '0')}.png` });
			}
		}
	});
}
