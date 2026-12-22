// P3 — DOES THE PITCH SHIFTER ACTUALLY MAKE A SOUND, AT THE RIGHT PITCH? It measures the rendered graph and
// the OUTPUT SAMPLES off a parallel analyser tap, never the UI's own claim about itself.
//
// THE FIXTURE IS WHAT MAKES IT DECISIVE. The audio the TV plays is the fake worker's instrumental: a WAV
// of three equal-amplitude sines (world/audio.ts, via world/workers.ts), so an FFT peak lands cleanly on one
// partial and moves by exactly the pitch ratio. A real recording could not carry that property. The worker
// writes the SAME tone for every library track, so `WORKER_INSTRUMENTAL_HZ` — not the library file's own
// frequencies — is what an FFT off the stage must show.
//
// CRITICAL = silence or a wedged decoder; HIGH = wrong pitch (>3%) or label/state disagreement. Every
// non-environment finding fails the run regardless of severity, so every one of them is an expect here.
//
// See docs/E2E.md#proving-audio.
//
// Two choices of MECHANISM:
//   · the key is moved by the singer's own G-26 sheet (Singing's Key and guide on `/turn`), its Key up and Key
//     down pressed with REAL Playwright clicks, never `evaluate(() => btn.click())`, as a singer presses them.
//     Restart, pause and skip are the playback ops the drawer's buttons send (`transportTap`).
//   · the TV takes ONE real tap before any shift: its AudioContext needs a user activation
//     (docs/E2E.md#gestures). It is the press T-07 asks for if the stage context is still suspended.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome, transportTap } from '../../world/actors';
import {
	attachTap,
	awaitMaster,
	readMaster,
	readTap,
	serverPlayback,
	singTrack,
	tapStage,
	TRACKS,
	WORKER_INSTRUMENTAL_HZ,
	type TapRead
} from './audio-probe-support';
import type { Page } from '@playwright/test';
import type { World } from '../../world/fixtures';

/** 2^(n/12) — one semitone is ~5.9%, which is why the tolerance below is 3%. */
const ratio = (n: number): number => Math.pow(2, n / 12);
const expectedHz = (n: number): number[] => WORKER_INSTRUMENTAL_HZ.map((f) => f * ratio(n));

/** A chord at amp 0.28/3 through Hann OLA is ~0.11–0.20 RMS; 0.02 is a very cautious floor. */
const RMS_FLOOR = 0.02;

/** How long every staged song plays: long enough that it never ends inside a test, whose keycaps go with it. */
const SONG_SECS = 240;

/** True iff at least TWO expected partials are within `tolPct` of some measured partial. The three fixture
 *  partials are near-equal in magnitude, so WHICH wins the peak bin is unstable across runs — judging the top
 *  few against the expected set is the stable form of the question. */
function matches(measured: { hz: number }[], expected: number[], tolPct = 3): boolean {
	let hits = 0;
	for (const e of expected) {
		if (measured.some((m) => Math.abs(m.hz - e) / e < tolPct / 100)) hits++;
	}
	return hits >= 2;
}

const top3 = (m: TapRead | null): string =>
	(m?.partials ?? [])
		.slice(0, 3)
		.map((p) => `${p.hz.toFixed(1)}Hz`)
		.join(', ');

const SHEET = '[data-region="sound-sheet"]';

/** The singer's G-26 sheet, opened from Singing on `/turn` (their song takes their phone there) unless it is up. */
async function openSound(phone: Page) {
	const sheet = phone.locator(SHEET);
	if (await sheet.isVisible()) return sheet;
	if (new URL(phone.url()).pathname !== '/turn') await phone.goto('/turn');
	await phone
		.locator('[data-turn-screen="singing"]')
		.getByRole('button', { name: 'Key and guide' })
		.click({ timeout: 30_000 });
	await expect(sheet).toBeVisible();
	return sheet;
}

/** The room's keyShift, as the server holds it. */
const serverKey = async (phone: Page) => (await serverPlayback(new URL(phone.url()).origin)).state.keyShift;

/** The sheet's Key stepper value: "0", "+2", "−3". `textContent`, so a transform dressed on it later cannot change
 *  the string read. */
async function readKeyLabel(phone: Page): Promise<string> {
	return ((await phone.locator(`${SHEET} [role="group"][aria-label="Key"] b`).first().textContent()) ?? '').trim();
}

function parseKeyLabel(label: string): number | null {
	if (label === '0') return 0;
	// The minus in the label is U+2212, not ASCII.
	const m = /([+\-−])(\d+)/.exec(label);
	if (!m) return null;
	return m[1] === '+' ? Number(m[2]) : -Number(m[2]);
}

/** #5755: each `play.key` the phone sent and the server's answer to it, with ms since the watch began, so a press the
 *  room never applied says whether it went out and what came back. */
const keyFrames = new WeakMap<Page, string[]>();

/** Before the phone's socket opens: a socket already open is one Playwright never reports. */
function watchKeyFrames(phone: Page): void {
	const log: string[] = [];
	const t0 = Date.now();
	const at = () => `${Date.now() - t0}ms`;
	const sent = new Set<string>();
	keyFrames.set(phone, log);
	const read = (payload: string | Buffer): Record<string, unknown> | null => {
		if (typeof payload !== 'string' || !payload.startsWith('{')) return null;
		return JSON.parse(payload) as Record<string, unknown>;
	};
	phone.on('websocket', (ws) => {
		log.push(`${at()} socket open`);
		ws.on('framesent', ({ payload }) => {
			const f = read(payload);
			const op = f?.op as { op?: string; keyShift?: number } | undefined;
			if (f?.t !== 'cmd' || op?.op !== 'play.key') return;
			sent.add(String(f.opId));
			log.push(`${at()} sent play.key ${op.keyShift} (${f.opId})`);
		});
		ws.on('framereceived', ({ payload }) => {
			const f = read(payload);
			if ((f?.t !== 'ack' && f?.t !== 'reject') || !sent.has(String(f.opId))) return;
			log.push(`${at()} ${f.t}${f.code ? ` ${f.code}` : ''} (${f.opId})`);
		});
		ws.on('close', () => log.push(`${at()} socket closed`));
	});
}

const framesOf = (phone: Page): string => (keyFrames.get(phone) ?? ['(not watched)']).join('\n  ') || '(none)';

/**
 * Press Key up or Key down until the server holds `target` and the stepper shows it. The stepper moves at once on
 * a tap and rolls back on a refusal (turn-sound.test.ts), so each press waits on the SERVER's keyShift, the round
 * trip, and only then reads the label. Returns what the label finally said, so a caller asserts on the reading.
 */
async function shiftTo(phone: Page, target: number): Promise<{ value: number | null; label: string }> {
	const sheet = await openSound(phone);
	let current = await serverKey(phone);
	let safety = 20;
	while (current !== target && safety-- > 0) {
		const before = current;
		await sheet.getByRole('button', { name: current < target ? 'Key up' : 'Key down' }).click();
		// The frames are read when the poll gives up, not when it starts: its `message` is fixed before any answer.
		await expect
			.poll(() => serverKey(phone), { timeout: 4_000 })
			.not.toBe(before)
			.catch((err: Error) => {
				throw new Error(
					`the room's keyShift never moved off ${before} after a Key press\nplay.key frames:\n  ${framesOf(phone)}\n\n${err.message}`
				);
			});
		current = await serverKey(phone);
	}
	await expect.poll(async () => parseKeyLabel(await readKeyLabel(phone))).toBe(current);
	const label = await readKeyLabel(phone);
	return { value: parseKeyLabel(label), label };
}

async function restart(phone: Page): Promise<void> {
	await transportTap(phone, 'restart');
}

/**
 * ONE reading of the output at `target`. The dwells are the physics: a ± press is a server round trip and then
 * a `postMessage` to the worklet, and the analyser needs fftSize/sampleRate = 171ms of audio in its window —
 * so a read taken the instant after a restart reads the tail of the PREVIOUS take.
 *
 * RESTARTED BEFORE EVERY READ, so each reading starts from the same point in the song however long the ladder
 * has taken to get there.
 */
async function measureAtShift(phone: Page, tv: Page, target: number): Promise<TapRead> {
	await shiftTo(phone, target);
	await phone.waitForTimeout(600);
	await restart(phone);
	await phone.waitForTimeout(700);
	// The new TV takes the key on its `tv.now`, which can land after the phone's label: a fixed dwell read the
	// previous step's pitch. So the reading is retaken until the partials land, for at most 4 s, and the last one is
	// what the assertions judge.
	let m = await readTap(tv);
	for (const end = Date.now() + 4_000; Date.now() < end && !(m.ok && matches(m.partials, expectedHz(target)));) {
		await tv.waitForTimeout(250);
		m = await readTap(tv);
	}
	return m;
}

interface StageGraph {
	/** The context's state, or null while no song has built the graph. */
	ctx: AudioContextState | null;
	/** Whether the bus is the pitch worklet (secure contexts) rather than a plain gain. */
	worklet: boolean;
}

/** The new TV's one stage graph (stage/stageAudio.ts, exposed on fixture builds as `encStageAudio`). It is built on
 *  the first song and kept: element → splitter → mergers → bus (the worklet) → tap → destination, so "it reaches the
 *  speakers" is the graph's shape, not a reading; the FFT ladder below is what proves the sound. */
async function readStageGraph(tv: Page): Promise<StageGraph> {
	return tv.evaluate(() => {
		const g = (globalThis as { encStageAudio?: { ctx: AudioContext; shifter: AudioWorkletNode | null } }).encStageAudio;
		return { ctx: g?.ctx.state ?? null, worklet: !!g?.shifter };
	});
}

interface Stage {
	worker: Awaited<ReturnType<typeof startFakeWorker>>;
	phone: Page;
	tv: Page;
}

/** A room with `tracks` processed and queued by one singer, a TV that has been tapped once, and the hook in. */
async function stage(world: World, tracks: { title: string; q: string }[] = [TRACKS.caroline]): Promise<Stage> {
	// Not the fixture's 8 s: on a slow runner an 8 s song ended mid-`shiftTo`, unmounting the keycaps for good (#2210),
	// and on the nightly's runner 60 s ran out the same way (the keycap "detached from the DOM", Nov 28 – Dec 3).
	const worker = await startFakeWorker(world, { seconds: SONG_SECS });
	const phone = await world.openPhone('P3Singer', { beforeJoin: watchKeyFrames });
	await openBrowseFromHome(phone);
	// The TV first: a song that comes on stage with no TV holds at its start (#5513), with no search on its phone.
	const tv = await world.openTv();
	for (const track of tracks) await singTrack(phone, world.baseURL, track);
	await awaitMaster(tv);
	await tapStage(tv);
	return { worker, phone, tv };
}

// WAS "…with no WebAudio graph at all": the old TV built its graph only on the first shift. The new TV plays every
// song through its one stage graph, so that half has no equivalent; the decoding half stands.
test('at keyShift 0 the audio decodes', async ({ world }) => {
	const { worker, tv } = await stage(world);
	try {
		const t0 = await awaitMaster(tv);
		// A MEASUREMENT INTERVAL: decoded bytes are a rate, so "it is decoding" only exists as a difference.
		await tv.waitForTimeout(2500);
		const t1 = await awaitMaster(tv);
		const detail =
			`decoded ${t0.decoded} → ${t1.decoded}, currentTime ${t0.currentTime.toFixed(2)} → ` +
			`${t1.currentTime.toFixed(2)}`;
		expect((t1.decoded ?? 0) - (t0.decoded ?? 0), `baseline decoded byte count: ${detail}`).toBeGreaterThan(0);
		expect(t1.currentTime - t0.currentTime, `baseline playhead: ${detail}`).toBeGreaterThan(1.2);
	} finally {
		await worker.stop();
	}
});

test('the phone Key label is the keyShift the server broadcast back', async ({ world }) => {
	const { worker, phone } = await stage(world);
	try {
		// FOUR readings of ONE claim — the label is the server's own value, not a local echo — so they share a
		// test: each `shiftTo` below starts from where the last one left the room.
		const to1 = await shiftTo(phone, 1);
		expect(to1.value, `+1: the phone label is the same string the server broadcasts back (${to1.label})`).toBe(1);
		const to0 = await shiftTo(phone, 0);
		expect(to0.value, `back to 0 (${to0.label})`).toBe(0);
		const to2 = await shiftTo(phone, 2);
		expect(to2.label, `label at +2: ${JSON.stringify(to2.label)}`).toContain('+2');
		const toN3 = await shiftTo(phone, -3);
		// U+2212, the typographic minus the label actually renders.
		expect(toN3.label, `label at -3: ${JSON.stringify(toN3.label)}`).toMatch(/[−-]3/);
	} finally {
		await worker.stop();
	}
});

test('a shift plays through the pitch worklet on a running context', async ({ world }) => {
	// WAS "the first shift builds a worklet graph that reaches the speakers". The new TV builds its graph on the first
	// song, not the first shift, and the wiring to the speakers is its fixed shape (readStageGraph); what a shift
	// needs is that the bus IS the worklet and the context runs.
	const { worker, phone, tv } = await stage(world);
	try {
		expect((await shiftTo(phone, 1)).value).toBe(1);
		await expect
			.poll(async () => readStageGraph(tv), {
				timeout: 10_000,
				message: 'the stage graph never ran with the pitch worklet as its bus — a shift cannot move the key'
			})
			.toEqual({ ctx: 'running', worklet: true });
	} finally {
		await worker.stop();
	}
});

test('at +1 semitone the element keeps decoding audio', async ({ world }) => {
	const { worker, phone, tv } = await stage(world);
	try {
		expect((await shiftTo(phone, 1)).value).toBe(1);
		await restart(phone);
		const a = await awaitMaster(tv);
		await tv.waitForTimeout(2500);
		const b = await awaitMaster(tv);
		expect(
			(b.decoded ?? 0) - (a.decoded ?? 0),
			`decoded ${a.decoded} → ${b.decoded} over 2.5s. Zero means the shifter silenced it.`
		).toBeGreaterThan(0);
	} finally {
		await worker.stop();
	}
});

test('across the shift ladder the output is audible and lands at 2^(n/12)', async ({ world }) => {
	const { worker, phone, tv } = await stage(world);
	try {
		// The ladder is ONE measurement pass: every reading comes off ONE tap on ONE graph, which is what makes
		// them comparable at all — a per-shift test would rebuild the graph and compare across two of them.
		expect((await shiftTo(phone, 1)).value).toBe(1);
		const tap = await attachTap(tv);
		expect(tap.ok, `analyser tap: ${JSON.stringify(tap)}`).toBe(true);

		// The stepper stops at ±4 (G-26), so +4 is the ladder's top.
		const ladder = [0, 1, 2, 3, -1, -3, 4];
		const readings = new Map<number, TapRead>();
		for (const n of ladder) readings.set(n, await measureAtShift(phone, tv, n));

		for (const n of ladder) {
			const m = readings.get(n)!;
			const sign = n >= 0 ? '+' : '';
			// SILENCE IS THE WORSE DEFECT, so it is asserted first: a shifter that silences the room is worse
			// than one that shifts wrong. Shift 0 is in the ladder deliberately — through the BUILT graph it is
			// the ratio-1 passthrough, which must be audible too.
			expect(
				m.ok ? m.rms : -1,
				`shift ${sign}${n}: output is NOT silent (RMS > ${RMS_FLOOR}) — rms=${m.rms.toFixed(4)} ${m.why ?? ''}`
			).toBeGreaterThan(RMS_FLOOR);
		}
		for (const n of ladder) {
			if (n === 0) continue; // the ratio-1 arm is the baseline the others are read against
			const m = readings.get(n)!;
			const sign = n >= 0 ? '+' : '';
			expect(
				m.ok && matches(m.partials, expectedHz(n)),
				`shift ${sign}${n}: two of the chord partials must land at 2^(${n}/12)× their fixture ` +
					`frequencies. measured top: ${top3(m)}   expected: ${expectedHz(n)
						.map((f) => f.toFixed(1) + 'Hz')
						.join(', ')}`
			).toBe(true);
		}
	} finally {
		await worker.stop();
	}
});

test('from 0 to +2 every partial moves by the same 2^(2/12), at the same loudness', async ({ world }) => {
	const { worker, phone, tv } = await stage(world);
	try {
		// A BARE PEAK-TO-PEAK RATIO IS MEANINGLESS here — the FFT may pick two different partials at the two
		// shifts — so this walks each fixture partial to its nearest measured neighbour and averages.
		expect((await shiftTo(phone, 1)).value).toBe(1);
		const tap = await attachTap(tv);
		expect(tap.ok, `analyser tap: ${JSON.stringify(tap)}`).toBe(true);
		const at0 = await measureAtShift(phone, tv, 0);
		const at2 = await measureAtShift(phone, tv, 2);
		expect(at0.ok && at2.ok, `readings: 0=${JSON.stringify(at0.why)} +2=${JSON.stringify(at2.why)}`).toBe(true);

		const closest = (freq: number, arr: { hz: number }[]) =>
			arr.reduce((best, p) => (Math.abs(p.hz - freq) < Math.abs(best.hz - freq) ? p : best), arr[0]!);
		let sum = 0;
		let n = 0;
		for (const fx of WORKER_INSTRUMENTAL_HZ) {
			const c0 = closest(fx, at0.partials);
			const c2 = closest(fx * ratio(2), at2.partials);
			if (c0 && c2) {
				sum += c2.hz / c0.hz;
				n++;
			}
		}
		const nearest = n > 0 ? sum / n : NaN;
		expect(
			Math.abs(nearest - ratio(2)) / ratio(2),
			`per-partial mean ratio = ${nearest.toFixed(4)}, dominant-peak ratio = ` +
				`${(at2.peakHz / at0.peakHz).toFixed(4)}, expected = ${ratio(2).toFixed(4)}`
		).toBeLessThan(0.03);
		expect(
			Math.abs(Math.log2(at2.rms / at0.rms)),
			`RMS must be roughly preserved: rms@0=${at0.rms.toFixed(4)} rms@+2=${at2.rms.toFixed(4)} ` +
				`ratio=${(at2.rms / at0.rms).toFixed(3)}`
		).toBeLessThan(1);
	} finally {
		await worker.stop();
	}
});

test('at +2 the pitch survives a pause and resume', async ({ world }) => {
	const { worker, phone, tv } = await stage(world);
	try {
		expect((await shiftTo(phone, 2)).value).toBe(2);
		const tap = await attachTap(tv);
		expect(tap.ok, `analyser tap: ${JSON.stringify(tap)}`).toBe(true);
		const before = await measureAtShift(phone, tv, 2);

		await transportTap(phone, 'playPause');
		await phone.waitForTimeout(700);
		const paused = await awaitMaster(tv);
		expect(paused.paused, `paused=${paused.paused}, currentTime=${paused.currentTime.toFixed(2)}`).toBe(true);

		await transportTap(phone, 'playPause');
		await phone.waitForTimeout(1200);
		const resumed = await awaitMaster(tv);
		expect(
			(resumed.decoded ?? 0) - (paused.decoded ?? 0),
			`resume must keep decoding: decoded ${paused.decoded} → ${resumed.decoded}`
		).toBeGreaterThan(0);
		expect(resumed.paused, `paused after resume=${resumed.paused}`).toBe(false);

		const after = await readTap(tv);
		expect(
			after.ok && matches(after.partials, expectedHz(2)),
			`the pitch must survive pause/resume: before pause top=[${top3(before)}] after resume top=[${top3(after)}]`
		).toBe(true);
	} finally {
		await worker.stop();
	}
});

test('a song change resets the shift and the fresh song still decodes', async ({ world }) => {
	// TWO tracks, because the advance needs somewhere to go; world/seed.ts always seeds four.
	const { worker, phone, tv } = await stage(world, [TRACKS.caroline, TRACKS.believin]);
	try {
		expect((await shiftTo(phone, 2)).value).toBe(2);
		const before = (await serverPlayback(world.baseURL)).state.currentEntryId;
		const shifted = (await awaitMaster(tv)).src;
		await transportTap(phone, 'skip');
		// Read off the server's state: the reset is a server write (player.ts songStart), so poll it rather than
		// dwelling on a guess, and only once the next song is the room's.
		await expect
			.poll(
				async () => {
					const { state } = await serverPlayback(world.baseURL);
					return state.currentEntryId !== before && state.keyShift === 0;
				},
				{ timeout: 10_000, message: 'the server must reset keyShift to 0 when the rotation advances' }
			)
			.toBe(true);
		// The song ending closed the sheet (G-26-AT-09); the next song's opens at 0.
		await openSound(phone);
		await expect.poll(() => readKeyLabel(phone)).toBe('0');

		// The same graph carries the fresh song, back at ratio 1. The TV swaps its master after the server moves on, so
		// wait for the new src, as p4's skip does: a counter read on the old song's element would fall (#6021).
		await expect
			.poll(async () => (await readMaster(tv))?.src ?? '', {
				timeout: 10_000,
				message: 'the TV must swap to the fresh song'
			})
			.not.toBe(shifted);
		const a = await awaitMaster(tv);
		await tv.waitForTimeout(1800);
		const b = await awaitMaster(tv);
		expect(
			(b.decoded ?? 0) - (a.decoded ?? 0),
			`audio must keep decoding on the fresh song after a shifted one: decoded ${a.decoded} → ${b.decoded}`
		).toBeGreaterThan(0);

		expect((await readStageGraph(tv)).ctx, 'the stage context must still run on the fresh song').toBe('running');
	} finally {
		await worker.stop();
	}
});

// NOT ASSERTED YET: "the 'sounding key' line renders when a real songProfile is present". world/workers.ts
// publishes a CORRECT profile (keyTonic 9, keyMode minor, a MIDI range), so `.key-head` IS reachable and the
// claim is measurable. It is left here as the next thing to add, not silently folded into the tests above.
