/*
 * P6 — WORD-TIMED LYRICS, on the new TV's T-04.
 *
 * THE FIXTURE CAN LOOK LIKE THE BUG. Every timing signal comes from the artifact the fake worker writes, so the
 * schema agreement is checked FIRST, and against the file the worker actually wrote rather than against a copy
 * of its shape — the old probe found the shipped fixture writing {startSec,endSec,text} where the TV parser
 * reads {start,end,word}, which dropped every word and made a healthy overlay read as broken. world/workers.ts
 * writes the parser's shape now, and the test below is what keeps it doing that. The expected line table is
 * DERIVED from the artifact on disk for the same reason: a hand-copied table is a second fixture that can drift.
 *
 * TWO SONGS ARE QUEUED, not one: the demo fixture is 8 seconds long, so a single track leaves no room to flip a
 * setting and watch it land. The room's lyric look (D-44 `tvLyrics`) lands from the next lyric line, so every
 * look claim is a poll.
 */
import { test, expect, type World } from '../../world/fixtures';
import { startFakeWorker, type FakeWorker } from '../../world/workers';
import { queueReady, transportTap } from '../../world/actors';
import { playedMedia } from '../../world/media';
import { parseLyricsDoc } from '$lib/tv/lyrics';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

/** The two demo tracks this probe queues, in rotation order. */
const SONGS = ['caroline', 'believin'];
/** 1080p is read from ~10 feet, so under this is unreadable. */
const MIN_LINE_PX = 40;
/** White ink on the dark stage clears 4.5:1 by construction, so AAA 7:1 is what catches a drop to a mid-grey. */
const MIN_CONTRAST = 7;
/** The tracking series: the old probe's own cadence and window. */
const SAMPLE_MS = 300;
const SAMPLE_COUNT = 20;
const SAMPLE_WINDOW_MS = 6_500;

const T04 = '[data-ui="enc-tv"][data-screen="T-04"]';
const CUR = `${T04} .ly[data-role="cur"]`;
const LY = `${T04} .ly`;

interface SongRow {
	id: string;
	title: string;
	source: string;
	instrumentalRef?: string | null;
	lyricsRef?: string | null;
}
interface SearchBody {
	ready: SongRow[];
	processing: SongRow[];
	results: SongRow[];
}
type Line = { start: number | null; end: number | null; words: { word: string; start: number; end: number }[] };

/**
 * Process one local library song and resolve when its ALIGN artifact has landed — `lyricsRef`, not merely ready:
 * the lyrics are what this probe is about.
 *
 * `awaitDemoTrack` first, because the library scan is a detached boot pass and the index is empty for seconds
 * after `/health` answers.
 */
async function processWithLyrics(world: World, page: Page, query: string): Promise<SongRow> {
	const track = await world.awaitDemoTrack(query);
	const res = await page.request.post('/api/process', { data: { mediaId: track.id } });
	if (!res.ok()) throw new Error(`/api/process refused "${query}": ${res.status()} ${await res.text()}`);
	let ready: SongRow | undefined;
	await expect
		.poll(
			async () => {
				const body = (await page.request
					.get(`/api/search?q=${encodeURIComponent(query)}`)
					.then((r) => r.json())) as SearchBody;
				ready = body.ready.find((r) => r.id === track.id && !!r.instrumentalRef && !!r.lyricsRef);
				return !!ready;
			},
			{ timeout: 60_000, message: `"${track.title}" never reached ready with a lyrics ref` }
		)
		.toBe(true);
	return ready as SongRow;
}

interface Stage {
	phone: Page;
	tv: Page;
	worker: FakeWorker;
	/** The lines the TV should be following, read off the artifact the worker wrote. */
	lines: Line[];
}

/** Online, with its sound really running (openTv()'s soundOn resumes the real context): every claim needs a moving
 *  playhead. */
async function soundRuns(tv: Page) {
	const scene = tv.locator('[data-ui="enc-tv"]');
	await expect(scene).toHaveAttribute('data-connection', 'online', { timeout: 15_000 });
	await expect(scene).not.toHaveAttribute('data-screen', 'T-07', { timeout: 10_000 });
}

/**
 * A room with two processed songs on the rotation and a TV playing the first, the lyric look at known values.
 *
 * It does NOT wait for the lyrics: that is P6-1's claim, and every other test asserts it as its own precondition.
 */
async function lyricsStage(world: World, o: { emptyFirst?: boolean } = {}): Promise<Stage> {
	const worker = await startFakeWorker(world);
	const phone = await world.openPhone('P6Phone');
	await world.becomeHost(phone);
	const first = await processWithLyrics(world, phone, SONGS[0]);
	await processWithLyrics(world, phone, SONGS[1]);
	if (!first.lyricsRef) throw new Error(`"${first.title}" reported ready with no lyricsRef`);
	const lyricsPath = join(world.mediaDir, first.lyricsRef);
	const doc = parseLyricsDoc(JSON.parse(readFileSync(lyricsPath, 'utf8')));
	if (!doc || doc.words.length === 0) {
		throw new Error(`the align artifact at ${lyricsPath} parsed to no words, so no timing claim has a subject`);
	}
	// There is no endpoint for clearing `lyricsRef`, so the ARTIFACT is replaced with content that parses to null,
	// before anything has read it.
	if (o.emptyFirst) writeFileSync(lyricsPath, '{}');
	await putLook(phone, { style: 'fill', font: 'plain', caps: 'as' });
	// The TV first, sound on: the songs are 8 s, so one queued before it would be half over by the time it plays.
	const tv = await world.openTv();
	await soundRuns(tv);
	// Two singers, one song each, the second in line while the first plays.
	const two = await world.openPhone('P6Two');
	await queueReady(phone, SONGS[0]);
	await queueReady(two, SONGS[1]);
	return { phone, tv, worker, lines: doc.lines };
}

/** D-44's lyric look, through the PHONE's request context, which holds the host session. */
async function putLook(page: Page, look: Record<string, unknown>): Promise<void> {
	const res = await page.request.put('/api/room/settings', { data: { patch: { tvLyrics: look } } });
	if (!res.ok()) throw new Error(`PUT /api/room/settings tvLyrics ${JSON.stringify(look)} -> ${res.status()}`);
}

/** One computed style of the sung line, or null while no line is being sung. */
const curStyle = (tv: Page, prop: 'fontFamily' | 'textTransform') =>
	tv.evaluate(
		([sel, p]) => {
			const el = document.querySelector(sel);
			return el ? getComputedStyle(el)[p] : null;
		},
		[CUR, prop] as const
	);

/** A line's letters only, so a line split into two rows or wrapped compares with its words. */
const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

test('the lyrics render on T-04 once the align artifact is available, without a reload', async ({ world }) => {
	const stage = await lyricsStage(world);
	try {
		// Long, because the song has to start on the TV first, and nothing reloads the TV meanwhile.
		await expect(
			stage.tv.locator(LY).first(),
			'no lyric line ever appeared on T-04 while a processed song with a lyricsRef was current'
		).toBeAttached({ timeout: 25_000 });
		await expect(stage.tv.locator(CUR)).toBeAttached({ timeout: 25_000 });
	} finally {
		await stage.worker.stop();
	}
});

test('the align artifact this suite writes uses the field names the TV parser reads', async ({ world }) => {
	const worker = await startFakeWorker(world);
	const phone = await world.openPhone('P6Schema');
	try {
		const song = await processWithLyrics(world, phone, SONGS[0]);
		const raw: unknown = JSON.parse(readFileSync(join(world.mediaDir, song.lyricsRef as string), 'utf8'));
		const parsed = parseLyricsDoc(raw);
		expect(
			parsed && parsed.lines.length > 0 && parsed.lines.every((l) => l.words.length > 0),
			`the worker's own align artifact parses to no words: ${JSON.stringify(raw).slice(0, 200)} — every word ` +
				`entry would be dropped by parseLyricsDoc and no line could ever be current, which reads as a lyrics ` +
				`defect when the FIXTURE is what is wrong`
		).toBe(true);
		expect(
			parsed?.lines.every((l) => l.start !== null && l.end !== null),
			'the artifact parses to lines with null bounds, so no line can ever become current'
		).toBe(true);
		// The check has teeth: the shape the OLD fixture wrote must still be REFUSED, or this test would pass on
		// a parser that accepted anything.
		const wrongShape = parseLyricsDoc({
			lines: [{ startSec: 0, endSec: 1, text: 'x', words: [{ text: 'x', startSec: 0, endSec: 1 }] }]
		});
		expect(
			wrongShape?.lines[0]?.words.length,
			'parseLyricsDoc accepted {startSec,endSec,text}, so this test can no longer tell the two shapes apart'
		).toBe(0);
	} finally {
		await worker.stop();
	}
});

interface TrackSample {
	currentTime: number;
	current: string | null;
	wipe: string | null;
}

test('the sung line walks the song and tracks the audio clock', async ({ world }) => {
	const stage = await lyricsStage(world);
	try {
		await expect(stage.tv.locator(CUR)).toBeAttached({ timeout: 25_000 });
		// Back to the top of the song through the REAL transport, so the series starts where the line table does
		// and the 8s fixture is not half spent before the first sample.
		await transportTap(stage.phone, 'restart');
		// From the TV's own song back at its start, so the series never straddles the restart.
		const tvSec = async () =>
			Math.max(-1, ...(await playedMedia(stage.tv)).filter((m) => !m.paused && !m.ended).map((m) => m.currentTime));
		await expect.poll(tvSec, { message: 'the TV never played the restart' }).toBeLessThan(1.5);
		await expect.poll(tvSec).toBeGreaterThanOrEqual(0);

		const samples: TrackSample[] = [];
		const started = Date.now();
		for (let i = 0; i < SAMPLE_COUNT && Date.now() - started < SAMPLE_WINDOW_MS; i++) {
			const currentTime = await tvSec();
			const dom = await stage.tv.evaluate((sel) => {
				const cur = document.querySelector(sel);
				return {
					current: cur ? [...cur.querySelectorAll('.ly-base')].map((b) => b.textContent ?? '').join(' ') : null,
					wipe: cur?.querySelector('.ly-wipe') ? getComputedStyle(cur.querySelector('.ly-wipe')!).transform : null
				};
			}, CUR);
			samples.push({ currentTime, ...dom });
			await new Promise((r) => setTimeout(r, SAMPLE_MS));
		}

		const withLine = samples.filter((s) => s.current);
		const distinctLines = new Set(withLine.map((s) => s.current)).size;
		const distinctWipes = new Set(samples.map((s) => s.wipe).filter(Boolean)).size;
		const clockMoved = (samples.at(-1)?.currentTime ?? -1) - (samples[0]?.currentTime ?? -1);
		// The line the clock is in: a line is current until its last word ends, then the next (TV-23).
		const timed = stage.lines.filter((l) => l.start !== null && l.end !== null);
		const expectedAt = (t: number) => timed.find((l) => t < l.end!) ?? timed.at(-1) ?? null;
		const judged = withLine.filter((s) => s.currentTime >= (timed[0]?.start ?? 0));
		const wordsOf = (l: Line | null) => letters((l?.words ?? []).map((w) => w.word).join(''));
		const matched = judged.filter((s) => wordsOf(expectedAt(s.currentTime)) === letters(s.current!));
		const detail =
			`${samples.length} samples, clock moved ${clockMoved.toFixed(3)}s, ` +
			`${withLine.length} with a sung line ${JSON.stringify([...new Set(withLine.map((s) => s.current))])}, ` +
			`${distinctWipes} distinct wipe transforms, ${matched.length}/${judged.length} on the clock's line`;
		console.log(`P6 tracking: ${detail}`);

		// ORDERED BY CAUSE: audio advancing with frozen words is one bug, moving words over stalled audio is
		// another, and a frozen-words finding on silent audio is CAUSED by the silence. The upstream claim fails
		// first so the diagnosis is not inverted.
		expect(clockMoved, `the audio clock did not advance during the tracking window — ${detail}`).toBeGreaterThan(1.0);
		expect(withLine.length, `not once was a line sung — ${detail}`).toBeGreaterThan(0);
		expect(distinctLines, `the sung line never moved on — ${detail}`).toBeGreaterThan(1);
		expect(distinctWipes, `the wipe stood still with the audio running — ${detail}`).toBeGreaterThan(1);
		expect(judged.length, `no sample fell inside the song's lines — ${detail}`).toBeGreaterThan(0);
		// A sample at a line change can read either side of it (the TV hears the song its output delay late).
		const onClock = matched.length / judged.length;
		expect(onClock, `the sung line does not follow the audio clock — ${detail}`).toBeGreaterThanOrEqual(0.6);
	} finally {
		await stage.worker.stop();
	}
});

test('the sung line is legible at TV distance: size and contrast', async ({ world }) => {
	const stage = await lyricsStage(world);
	try {
		// ONE reading at 1920x1080, POLLED until a line is being sung.
		type Geom = { px: number; color: string; floor: string; text: string };
		let reading: Geom | null = null;
		await expect
			.poll(
				async () => {
					reading = await stage.tv.evaluate((sel) => {
						const cur = document.querySelector(sel);
						if (!cur) return null;
						// The floor under the line: its nearest ancestor that paints one.
						let floor = 'rgb(0, 0, 0)';
						for (let el = cur.parentElement; el; el = el.parentElement) {
							const bg = getComputedStyle(el).backgroundColor;
							if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
								floor = bg;
								break;
							}
						}
						const cs = getComputedStyle(cur);
						return { px: parseFloat(cs.fontSize), color: cs.color, floor, text: cur.textContent?.trim() ?? '' };
					}, CUR);
					return reading !== null;
				},
				{ timeout: 25_000, message: 'no sung line was on stage to measure' }
			)
			.toBe(true);
		// Assigned inside the poll, so control flow still types it `null` here.
		const geom = reading as Geom | null;

		expect(
			geom?.px,
			`the sung line is ${geom?.px}px at 1920x1080 — a couch-distance TV needs >=${MIN_LINE_PX}px (${JSON.stringify(geom)})`
		).toBeGreaterThanOrEqual(MIN_LINE_PX);

		const lum = (c: string) => {
			const m = /rgba?\((\d+)[^\d]+(\d+)[^\d]+(\d+)/.exec(c);
			expect(m, `the colour ${c} is not an rgb() this can measure`).not.toBeNull();
			const lin = [1, 2, 3]
				.map((i) => Number(m![i]) / 255)
				.map((s) => (s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)));
			return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
		};
		const ratio = (lum(geom!.color) + 0.05) / (lum(geom!.floor) + 0.05);
		expect(
			ratio,
			`ink ${geom?.color} on ${geom?.floor} is ${ratio.toFixed(1)}:1 — below the AAA ${MIN_CONTRAST}:1 for large text`
		).toBeGreaterThanOrEqual(MIN_CONTRAST);
	} finally {
		await stage.worker.stop();
	}
});

test('the stage never names where its lyrics came from', async ({ world }) => {
	// The room cannot act on WHERE the words came from (proposal 09), so the stage names no source; it stays on the
	// singer's phone. world/workers.ts publishes the candidate with `textSource: 'asr'`, so there is one to name.
	const stage = await lyricsStage(world);
	try {
		await expect(stage.tv.locator(CUR)).toBeAttached({ timeout: 25_000 });
		for (const label of ['Auto-transcribed', 'LRCLIB', 'From the video captions', 'Pasted by hand']) {
			await expect(stage.tv.locator(T04), `the stage names its lyric source: "${label}"`).not.toContainText(label);
		}
	} finally {
		await stage.worker.stop();
	}
});

test('the lyric style (fill / line) applies live: a wipe, or the line lit whole', async ({ world }) => {
	const stage = await lyricsStage(world);
	try {
		await expect(stage.tv.locator(CUR)).toBeAttached({ timeout: 25_000 });
		// `fill` runs the engine's wipe on the sung line's rows (`data-live`); `line` lights it whole with none.
		const live = () => stage.tv.locator(`${CUR} .row[data-live]`).count();
		await expect.poll(live, { message: 'the sung line did not start with a wipe' }).toBeGreaterThan(0);
		await putLook(stage.phone, { style: 'line' });
		await expect.poll(live, { timeout: 15_000, message: 'style=line left a wipe on the sung line' }).toBe(0);
		await expect(stage.tv.locator(CUR)).toBeAttached();
		await putLook(stage.phone, { style: 'fill' });
		await expect.poll(live, { timeout: 15_000, message: 'style=fill did not bring the wipe back' }).toBeGreaterThan(0);
	} finally {
		await stage.worker.stop();
	}
});

test('the lyric font (plain / sign) changes the sung line live', async ({ world }) => {
	const stage = await lyricsStage(world);
	try {
		await expect(stage.tv.locator(CUR)).toBeAttached({ timeout: 25_000 });
		let plain: string | null = null;
		await expect
			.poll(async () => (plain = await curStyle(stage.tv, 'fontFamily')), {
				message: 'the sung line reported no font family'
			})
			.not.toBeNull();
		await putLook(stage.phone, { font: 'sign' });
		await expect
			.poll(() => curStyle(stage.tv, 'fontFamily'), {
				timeout: 15_000,
				message: `font=sign left the family at ${JSON.stringify(plain)}`
			})
			.not.toBe(plain);
		await putLook(stage.phone, { font: 'plain' });
		await expect
			.poll(() => curStyle(stage.tv, 'fontFamily'), { timeout: 15_000, message: 'font=plain did not restore it' })
			.toBe(plain);
	} finally {
		await stage.worker.stop();
	}
});

test('the lyric case applies via text-transform live', async ({ world }) => {
	const stage = await lyricsStage(world);
	try {
		await expect(stage.tv.locator(CUR)).toBeAttached({ timeout: 25_000 });
		await putLook(stage.phone, { caps: 'caps' });
		await expect
			.poll(() => curStyle(stage.tv, 'textTransform'), { timeout: 15_000, message: 'caps did not reach the line' })
			.toBe('uppercase');
		await putLook(stage.phone, { caps: 'as' });
		await expect
			.poll(() => curStyle(stage.tv, 'textTransform'), { timeout: 15_000, message: 'as-written left it uppercased' })
			.not.toBe('uppercase');
	} finally {
		await stage.worker.stop();
	}
});

test('a media with an EMPTY lyrics artifact renders no broken lyrics', async ({ world }) => {
	const stage = await lyricsStage(world, { emptyFirst: true });
	try {
		// The first song's turn, whose artifact is the empty one.
		await expect(stage.tv.locator(`${T04} header.band`)).toContainText('P6Phone', { timeout: 25_000 });

		// No lyric line at all, or none sung and none with text: both are a song with no lyrics, not a broken one.
		let empty: { rows: number; cur: boolean; text: number } | null = null;
		await expect
			.poll(
				async () => {
					empty = await stage.tv.evaluate(
						([ly, cur]) => ({
							rows: document.querySelectorAll(ly).length,
							cur: document.querySelector(cur) !== null,
							text: (document.querySelector(`${ly}:not(:empty)`)?.textContent ?? '').trim().length
						}),
						[LY, CUR] as const
					);
					return empty.rows === 0 || (!empty.cur && empty.text === 0);
				},
				{ message: 'an empty lyrics artifact left lyric lines on stage' }
			)
			.toBe(true);
		// …and the song plays on.
		await expect(stage.tv.locator(T04)).toBeAttached();
	} finally {
		await stage.worker.stop();
	}
});

// Pending T-04 romanization: the new TV has no reading (proposal 46) and no translation bar (proposal 49) yet. They
// are being built on T-04, and each test comes back with its body, on T-04's own selectors, when they land.
for (const title of [
	'the reading sits under sung rows, the current and the next, and the switch takes it off the reel live (proposal 46)',
	'Translation puts the English in a bar with the reading on and in its slot with it off, and the reading fills with the words (proposal 49)',
	'the English bar clears the singer pill and the join corner, and a filling reading keeps its head (#1613)'
]) {
	test(title, () => test.fixme(true, 'pending T-04 romanization (#2154)'));
}
