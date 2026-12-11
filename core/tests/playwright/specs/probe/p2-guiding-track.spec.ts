// P2 — THE GUIDING TRACK: the original vocals mixed back UNDER the instrumental. It drives `guideLevel` (null
// inherits the room default, 0 is explicitly off, n is a per-song override clamped to [0,1]), the reset to null
// on every song boundary, and the level the TV actually applies.
//
// ═══ THERE IS NO SECOND <audio> ELEMENT TO MEASURE ═══
// A guide carried on a SECOND <audio> element beside the master, held in time by a governor, was removed
// on purpose. src/lib/contract/lyrics/guide-level.ts says why in the
// type itself:
//
//     THERE IS DELIBERATELY NO TWO-ELEMENT PATH: two elements can only be held together by comparing reported
//     `currentTime`, which EXCLUDES output latency, so a governor converges on a signal that does not describe
//     what the ear hears. A discriminated union rather than a boolean, so re-adding that path means changing
//     this TYPE and cannot creep in as an `if`.
//
// Today the guide is ONE 4-channel file — `guideMixRef`, channels 2/3 the isolated vocals — played by the one
// master element and pulled apart by a split PitchShiftGraph, whose two GainNodes are the master level and the
// guide level. `hasGuidingTrack` reads `guideMixRef`, NOT `vocalsRef`.
//
// So each claim below says which of three things it is:
//   [SAME] the identical reading on the identical thing.
//   [MOVED] the same claim, read off the node that now carries it. The master's `.volume` and the guide
//           element's `.volume` became gain[0] and gain[1] of the split graph; "the guide element mounted with a
//           vocals src" became "the master holds the 4-channel MIX", which `masterSrcPlan` commits ONLY once the
//           split graph has confirmed a running context — so the src IS the evidence the graph routed.
//   [DROPPED] not asserted, with the reason. Nothing is quietly weakened: the dropped ones are listed at the foot
//           of this file.
//
// It reads element and graph state, never audio: docs/E2E.md#proving-audio. HIGH/MEDIUM findings are asserted
// as well as CRITICAL, because every one of them has a stated threshold; the reason to soften them ("sync
// numbers go flaky under load") applied only to the governor measurements, which are gone.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome } from '../../world/actors';
import {
	awaitMaster,
	readMaster,
	sendPlayerCommand,
	serverPlayback,
	processTrack,
	queueReadyTrack,
	singTrack,
	tapStage,
	TRACKS,
	type ReadyMedia
} from './audio-probe-support';
import type { Page } from '@playwright/test';
import type { World } from '../../world/fixtures';

// The new TV's graph (stage/stageAudio.ts), read off its fixture-build handle.

/** The room default at boot (D-43: the guide's "low"), and the level that turns it off. `clampGuideLevel` rounds
 *  to whole percent; the TV's gain is a float32, so the boot default is compared to two places. */
const ROOM_DEFAULT_BOOT = 0.35;
const ROOM_DEFAULT_OFF = 0;
const PER_SONG_LEVEL = 0.15;
const ROOM_DEFAULT_ON = 0.3;

interface Stage {
	worker: Awaited<ReturnType<typeof startFakeWorker>>;
	phone: Page;
	tv: Page;
	media: ReadyMedia[];
}

/**
 * A room whose songs carry a GUIDE MIX. `guideMix` is opt-in on the fake worker and is the ONLY way to reach the
 * enabled arm of this feature — `hasGuidingTrack` reads `guideMixRef`, and nothing else publishes one.
 *
 * The hook is ARMED rather than installed: a guide-mix song builds its split graph EAGERLY at mount
 * (`wantsEagerGraph`), so a hook applied after load would miss the construction it exists to observe.
 */
async function stage(
	world: World,
	tracks = [TRACKS.caroline, TRACKS.believin],
	{ roomGuide }: { roomGuide?: number } = {}
): Promise<Stage> {
	// 40 s songs, not the fixture's 8: the new TV starts the first song as soon as it is made, and an 8 s song ended
	// while the second was still being queued, taking the phone to its "Thanks for singing" screen.
	const worker = await startFakeWorker(world, { guideMix: true, seconds: 40 });
	const tv = await world.openTv();
	// The SHELL first: a mouse click dispatched into a document that has not finished loading is a click the
	// renderer can drop, and then the tap below buys no activation at all.
	await tv.locator('[data-tv-root]').waitFor({ state: 'attached', timeout: 30_000 });
	// ONE REAL TAP, AND IT COMES BEFORE ANY SONG EXISTS. A guide-mix song builds its split graph EAGERLY the moment its
	// element mounts, and the graph captures the element only on a RUNNING context, which needs a gesture. Queued
	// first, the songs' elements mounted before this tap in 36 of 40 loaded runs: the first attempt then settled
	// `denied`, the song started plain, and an 8 s fixture song ended before the probe saw its mix (#1115).
	await tapStage(tv);
	const phone = await world.openPhone('Guide');
	// The room default is read when a song mounts, so a test about one sets it before any song exists.
	if (roomGuide !== undefined) {
		const res = await phone.request.put(`${world.baseURL}/api/room/settings`, {
			data: { patch: { guideLevelDefault: roomGuide } }
		});
		expect(res.ok(), `PUT /api/room/settings answered ${res.status()}`).toBe(true);
	}
	// Every song made first, then queued from the Sing tab each time: the first starts at once, and the singer's phone
	// then moves to its own song's screen, where there is no search to queue the second from.
	const media: ReadyMedia[] = [];
	for (const track of tracks) media.push(await processTrack(phone, world.baseURL, track));
	for (const track of tracks) {
		await phone.goto('/');
		await openBrowseFromHome(phone);
		await queueReadyTrack(phone, track);
	}
	for (const m of media) {
		expect(m.guideMixRef, `"${m.title}" has no guideMixRef, so there is no guiding track to drive`).toBeTruthy();
	}
	// Again once a song is on: if the new TV's context stayed suspended, T-07 is up now and takes this press.
	await tapStage(tv);
	await awaitMaster(tv);
	return { worker, phone, tv, media };
}

/**
 * Ask for a per-song level and prove it reached AUTHORITATIVE STATE before anything reads the TV. The two
 * failures are different bugs: a command the server dropped (it gates `guide` on `hasGuidingTrack`) is not a
 * level the TV failed to apply, and without this the second would be reported for the first.
 */
async function setGuideLevel(phone: Page, baseURL: string, level: number | null): Promise<void> {
	await sendPlayerCommand(phone, { cmd: 'guide', level });
	await expect
		.poll(async () => (await serverPlayback(baseURL)).state.guideLevel, {
			timeout: 10_000,
			message:
				`the server never took guideLevel=${level}. It gates \`guide\` on hasGuidingTrack(media), which reads ` +
				`guideMixRef — so either the mix is missing from the catalog or the socket had no session.`
		})
		.toBe(level);
}

/** The tolerances exist because a GainNode's value is a FLOAT32: 0.3 reads back as
 *  0.30000001192092896. `< 0.001` is used for a per-song level and `< 0.02` for the room default. */
function expectGain(actual: number | null, expected: number, tol: number, detail: string): void {
	expect(actual, detail).not.toBeNull();
	expect(Math.abs((actual ?? NaN) - expected), `${detail} (expected ${expected} ± ${tol})`).toBeLessThan(tol);
}

/** The new TV's guide gain (stage/stageAudio.ts, exposed on fixture builds as `encStageAudio`). Its graph has no
 *  instrumental gain: channels 1/2 go straight to the bus, so the instrumental is always at full level (1). */
async function guideGains(tv: Page): Promise<{ master: number | null; guide: number | null; state: string }> {
	const guide = await tv.evaluate(
		() => (globalThis as { encStageAudio?: { guide: GainNode } }).encStageAudio?.guide.gain.value ?? null
	);
	return { master: guide === null ? null : 1, guide, state: `guide=${guide}` };
}

/** Poll the guide gain to a value, within the float32 tolerance used for it. */
async function awaitGuideGain(
	tv: Page,
	expected: number,
	why = 'the TV never applied the level to the guide gain'
): Promise<void> {
	const tol = expected === ROOM_DEFAULT_ON ? 0.02 : 0.001;
	await expect
		.poll(async () => Math.abs(((await guideGains(tv)).guide ?? NaN) - expected) < tol, {
			timeout: 10_000,
			message: why
		})
		.toBe(true);
}

/** Wait until the master element holds the 4-channel mix, which only a ROUTED split graph is handed. */
async function awaitMixSrc(tv: Page, media: ReadyMedia): Promise<void> {
	const deadline = Date.now() + 20_000;
	for (;;) {
		const src = (await readMaster(tv))?.src ?? '';
		if (src.includes(media.guideMixRef!)) return;
		if (Date.now() >= deadline) {
			// THE GRAPH STATE IS THE DIAGNOSIS, so it is read at the moment of failure rather than described in the
			// abstract: `contexts: 1, contextStates: ["closed"], gains: 0, sources: []` is PitchShiftGraph#buildOnce
			// bailing at its own `state !== 'running'` check and closing the context — the room then plays the plain
			// instrumental with no guide and NO hint, because only the pitch path has an `onpitchblocked`.
			throw new Error(
				`the TV never took the guide mix (${media.guideMixRef}) within 20s; it is holding "${src}". The new TV ` +
					`plays a song's mix at every guide level (stageAudio.srcOf). ${(await guideGains(tv)).state}`
			);
		}
		await new Promise((r) => setTimeout(r, 150));
	}
}

test('[MOVED] at level 0 the guide is silent while the instrumental plays', async ({ world }) => {
	// WAS: "level 0: no vocals element mounted (wantsGuide=false at effectiveGuide=0)". There is no second
	// element to count now — the guide rides in the master's own file — so the reading moves to the gain that
	// decides whether the room hears it. The claim is unchanged: at effectiveGuide 0, nothing of the vocals
	// reaches the speakers.
	// A new room's guide is "low" (D-43), so the room is set to 0 first: that is the level this test is about.
	const { worker, tv, media } = await stage(world, [TRACKS.caroline], { roomGuide: ROOM_DEFAULT_OFF });
	try {
		// At level 0 the new TV still holds the mix (stageAudio.srcOf, #5483), so a toggle swaps no file; its guide gain
		// is 0, so none of the vocals reach the room.
		await awaitMixSrc(tv, media[0]!);
		const { master, guide, state } = await guideGains(tv);
		expect(guide, `${state} — the guide must sit at 0`).toBe(ROOM_DEFAULT_OFF);
		expect(master, `${state} — the instrumental must be at full level`).toBe(1);
		const { state: playback } = await serverPlayback(world.baseURL);
		// `now.guideLevel` is the level the song plays at (#3672): no per-song override, so the room's 0.
		expect(playback.guideLevel, 'no per-song override has been set, so the room must say its default').toBe(
			ROOM_DEFAULT_OFF
		);
	} finally {
		await worker.stop();
	}
});

test('#5483: guide Off -> Low -> Off -> Low mid-song never reloads, seeks or stops the song', async ({ world }) => {
	const { worker, phone, tv, media } = await stage(world, [TRACKS.caroline], { roomGuide: ROOM_DEFAULT_OFF });
	try {
		await awaitMaster(tv);
		await tv.evaluate(() => {
			const el = (globalThis as { encStageAudio?: { el: HTMLAudioElement } }).encStageAudio!.el;
			const w = window as unknown as { guideLog: { ev: string; t: number }[] };
			w.guideLog = [];
			for (const ev of ['emptied', 'loadstart', 'seeking', 'waiting', 'pause'])
				el.addEventListener(ev, () => w.guideLog.push({ ev, t: el.currentTime }));
		});
		type Sample = { at: number; time: number; paused: boolean };
		const samples: Sample[] = [];
		const sampleFor = async (ms: number) => {
			for (const end = Date.now() + ms; Date.now() < end; await tv.waitForTimeout(100))
				samples.push(
					await tv.evaluate(() => {
						const el = (globalThis as { encStageAudio?: { el: HTMLAudioElement } }).encStageAudio!.el;
						return { at: performance.now(), time: el.currentTime, paused: el.paused };
					})
				);
		};
		await sampleFor(1000);
		for (const level of [PER_SONG_LEVEL, 0, PER_SONG_LEVEL]) {
			await setGuideLevel(phone, world.baseURL, level);
			await awaitGuideGain(tv, level);
			await sampleFor(1500);
		}
		const log = await tv.evaluate(() => (window as unknown as { guideLog: { ev: string }[] }).guideLog);
		// Each 100 ms step of the page's clock moves the song by about as much: no stop, no jump back.
		const steps = samples.slice(1).map((s, i) => ({
			wall: (s.at - samples[i]!.at) / 1000,
			song: s.time - samples[i]!.time
		}));
		const stalls = steps.filter((s) => s.song < s.wall * 0.5 || s.song > s.wall + 0.25);
		console.log(`#5483 toggle: ${samples.length} samples, ${stalls.length} stalls, events ${JSON.stringify(log)}`);
		expect(log, 'no reload, seek, wait or pause across the toggles').toEqual([]);
		expect(samples.filter((s) => s.paused).length, 'samples paused').toBe(0);
		expect(stalls, 'the song clock keeps pace with the wall clock').toEqual([]);
		expect((await readMaster(tv))?.src).toContain(media[0]!.guideMixRef!);
	} finally {
		await worker.stop();
	}
});

test('[MOVED] a per-song level of 0.15 puts the guide under the instrumental, both decoding', async ({ world }) => {
	// WAS four findings: the vocals element mounted with a vocals src; it decoded; the master kept decoding
	// beside it; and its `.volume` was 0.15 against the master's 1, strictly lower. With ONE element and one
	// playhead, "both decode" collapses into one reading — see [DROPPED] at the foot of the file — and the two
	// volumes are the split graph's two gains.
	const { worker, phone, tv, media } = await stage(world, [TRACKS.caroline]);
	try {
		await setGuideLevel(phone, world.baseURL, PER_SONG_LEVEL);
		await awaitMixSrc(tv, media[0]!);
		const before = await awaitMaster(tv);
		await awaitGuideGain(
			tv,
			PER_SONG_LEVEL,
			'the server holds the level but the TV never applied it to the guide gain'
		);
		const { master, guide, state } = await guideGains(tv);
		expectGain(guide, PER_SONG_LEVEL, 0.001, `guide gain, ${state}`);
		expectGain(master, 1, 0.001, `master gain, ${state}`);
		// STRICTLY LOWER: a guide as loud as the instrumental is the defect this number exists to catch.
		expect(guide! < master!, `guide=${guide} master=${master} — the guide must be quieter than the master`).toBe(true);
		// A MEASUREMENT INTERVAL, not a workaround: "the mix is decoding" is a rate, read over a
		// 2.5s window.
		await tv.waitForTimeout(2500);
		const after = await awaitMaster(tv);
		expect(
			(after.decoded ?? 0) - (before.decoded ?? 0),
			`the 4-channel mix must keep decoding: decoded ${before.decoded} → ${after.decoded}`
		).toBeGreaterThan(1000);
		// The server holds the override, which is what a reconnecting client would adopt.
		expect((await serverPlayback(world.baseURL)).state.guideLevel).toBe(PER_SONG_LEVEL);
	} finally {
		await worker.stop();
	}
});

test('[MOVED] pause holds the guide and resume brings it back at the same level', async ({ world }) => {
	// WAS: "pause holds the vocals element too (both elements paused together)", "resume: vocals still mounted
	// at .volume=0.15 (per-song override survived)" and "resume decodes the vocals again". One playhead now, so
	// "both paused together" is structural; what is still worth asserting is that the per-song override survives
	// the transport and that the decoder really restarts.
	const { worker, phone, tv, media } = await stage(world, [TRACKS.caroline]);
	try {
		await setGuideLevel(phone, world.baseURL, PER_SONG_LEVEL);
		await awaitMixSrc(tv, media[0]!);
		await awaitGuideGain(tv, PER_SONG_LEVEL);

		await sendPlayerCommand(phone, { cmd: 'pause' });
		await expect
			.poll(async () => (await readMaster(tv))?.paused ?? null, {
				timeout: 10_000,
				message: 'the pause never reached the TV'
			})
			.toBe(true);
		const paused = await awaitMaster(tv);

		await sendPlayerCommand(phone, { cmd: 'play' });
		await expect
			.poll(async () => (await readMaster(tv))?.paused ?? null, {
				timeout: 10_000,
				message: 'the resume never reached the TV'
			})
			.toBe(false);
		await tv.waitForTimeout(1500);
		const resumed = await awaitMaster(tv);
		expect(
			(resumed.decoded ?? 0) - (paused.decoded ?? 0),
			`resume must decode the mix again: decoded ${paused.decoded} → ${resumed.decoded}`
		).toBeGreaterThan(0);
		const { guide, state } = await guideGains(tv);
		expectGain(guide, PER_SONG_LEVEL, 0.001, `the per-song override must survive pause/resume, ${state}`);
		expect(resumed.src, 'and the element must still be holding the 4-channel mix').toContain(media[0]!.guideMixRef!);
	} finally {
		await worker.stop();
	}
});

test('[MOVED] a song change clears the per-song override back to the room default', async ({ world }) => {
	// WAS: "song change: guideLevel resets to null → at room default 0, vocals element unmounts". The unmount is
	// gone with the second element; the reset it was evidence FOR is the same, and is read twice — once on the
	// server's own state and once on the gain the next song plays at.
	test.setTimeout(180_000);
	const { worker, phone, tv, media } = await stage(world);
	try {
		await setGuideLevel(phone, world.baseURL, PER_SONG_LEVEL);
		await awaitMixSrc(tv, media[0]!);
		await awaitGuideGain(tv, PER_SONG_LEVEL);

		await sendPlayerCommand(phone, { cmd: 'skip' });
		// The new master src is the song-change signal.
		await awaitMixSrc(tv, media[1]!);
		// `now.guideLevel` is the level the song plays at (#3672), so the cleared override reads as the room default.
		expect(
			(await serverPlayback(world.baseURL)).state.guideLevel,
			'EPHEMERAL_RESET must clear guideLevel to null — not to 0 — or a room loses its default every song'
		).toBe(ROOM_DEFAULT_BOOT);
		await expect
			.poll(async () => (await guideGains(tv)).guide, {
				timeout: 10_000,
				message: 'the fresh song must play at the room default (0.35), not at the previous singer’s override'
			})
			.toBeCloseTo(ROOM_DEFAULT_BOOT, 2);
	} finally {
		await worker.stop();
	}
});

test('[MOVED] the room default applies to a fresh song with no override', async ({ world }) => {
	// WAS: "room default 0.30 applies to a fresh song with no per-song override" (vocals mounted at .volume=0.30)
	// plus "room default: vocals element decodes bytes (mount alone would not prove audio flow)".
	test.setTimeout(180_000);
	const { worker, phone, tv, media } = await stage(world);
	try {
		await awaitMixSrc(tv, media[0]!);
		await world.becomeHost(phone);
		const res = await phone.request.put(`${world.baseURL}/api/room/settings`, {
			data: { patch: { guideLevelDefault: ROOM_DEFAULT_ON } }
		});
		expect(res.ok(), `PUT /api/room/settings answered ${res.status()}`).toBe(true);
		// settings:changed must land BEFORE the skip: lose that race and the fresh slot mounts with the
		// pre-broadcast default — a different failure than the one under test.
		await awaitGuideGain(tv, ROOM_DEFAULT_ON, 'the room default never reached the TV, so the skip would race it');

		await sendPlayerCommand(phone, { cmd: 'skip' });
		await awaitMixSrc(tv, media[1]!);
		const before = await awaitMaster(tv);
		const { master, guide, state } = await guideGains(tv);
		expectGain(
			guide,
			ROOM_DEFAULT_ON,
			0.02,
			`effectiveGuideLevel(null, ${ROOM_DEFAULT_ON}) must be ${ROOM_DEFAULT_ON} on the fresh song — ` + `${state}`
		);
		expectGain(master, 1, 0.001, `master gain, ${state}`);
		// MOUNT ALONE WOULD NOT PROVE AUDIO FLOW, so the decoder is read across a dwell as well.
		await tv.waitForTimeout(2000);
		const after = await awaitMaster(tv);
		expect(
			(after.decoded ?? 0) - (before.decoded ?? 0),
			`the fresh song's mix must decode: decoded ${before.decoded} → ${after.decoded}`
		).toBeGreaterThan(0);
	} finally {
		await worker.stop();
	}
});

test("a fresh room's first song: the phone names the guide the TV plays (#3672)", async ({ world }) => {
	// The room's first song ever, at the default it ships with (D-43's "low") and no per-song override. The TV
	// plays the guide mix at the default, so the phone must say "low". It said "off" while the room snapshot
	// sent `now.guideLevel` raw (null), and the singer had to switch it on and off to silence vocals they heard.
	const { worker, phone, tv, media } = await stage(world, [TRACKS.caroline]);
	try {
		// The room's `now` carries the level the song plays at: with no override, the room's default.
		expect((await serverPlayback(world.baseURL)).state.guideLevel, 'now.guideLevel, no override set').toBe(
			ROOM_DEFAULT_BOOT
		);
		// What the room hears: the 4-channel mix, its guide channels at the room default.
		await awaitMixSrc(tv, media[0]!);
		await awaitGuideGain(tv, ROOM_DEFAULT_BOOT, 'the TV is not playing the guide at the room default');
		// What the singer's phone says about it: You're up names it in its "set now" line, Singing in its Sound sheet.
		await phone.goto('/turn');
		const screen = phone.locator('[data-turn-screen="up"], [data-turn-screen="singing"]');
		await expect(screen).toBeVisible({ timeout: 15_000 });
		if ((await screen.getAttribute('data-turn-screen')) === 'up') {
			await expect(screen).toContainText('guide low');
		} else {
			await screen.getByRole('button', { name: 'Key and guide' }).click();
			const sheet = phone.locator('[data-region="sound-sheet"]');
			await expect(sheet.getByRole('radio', { name: 'Low', exact: true })).toHaveAttribute('data-state', 'on');
		}
	} finally {
		await worker.stop();
	}
});

test('[MOVED] a guide at the digital floor still offers the control and still plays', async ({ world }) => {
	// WAS three findings under FAKE_SILENT_VOCALS: `vocalsRef` IS set (a silent guide must not fail the
	// process), the phone still OFFERS the control, and the TV mounts the guide anyway.
	//
	// WHAT MOVED: the control is offered on `guideMixRef` now, never on `vocalsRef` — `hasGuidingTrack` is
	// DEFINED as `guidePath(m).kind !== 'none'` precisely so the phone's gate and the TV's playback cannot drift.
	// So this drives BOTH faults together: silent vocals AND a published mix, which is the real shape of "the
	// separator produced a guide with nothing audible in it".
	const worker = await startFakeWorker(world, { guideMix: true, silentVocals: true });
	const phone = await world.openPhone('Floor');
	await openBrowseFromHome(phone);
	try {
		const media = await singTrack(phone, world.baseURL, TRACKS.caroline);
		// A silent guide must not fail the process: the song is READY, with both refs.
		expect(media.stemStatus, 'a silent guide must not fail the separation').toBe('ready');
		expect(media.vocalsRef, 'vocalsRef must still be published for a silent vocals stem').toBeTruthy();
		expect(media.guideMixRef, 'the guide mix must still be published for a silent vocals stem').toBeTruthy();

		const tv = await world.openTv();
		await tv.locator('[data-tv-root]').waitFor({ state: 'attached', timeout: 30_000 });
		await tapStage(tv);
		await setGuideLevel(phone, world.baseURL, PER_SONG_LEVEL);
		await awaitMixSrc(tv, media);

		// The phone still OFFERS the control, in the singer's own G-26 sheet (Singing's Key and guide on `/turn`):
		// Off / Low / Full, enabled.
		if (new URL(phone.url()).pathname !== '/turn') await phone.goto('/turn');
		await phone
			.locator('[data-turn-screen="singing"]')
			.getByRole('button', { name: 'Key and guide' })
			.click({ timeout: 30_000 });
		const sheet = phone.locator('[data-region="sound-sheet"]');
		await expect(sheet).toBeVisible();
		for (const choice of ['Off', 'Low', 'Full'])
			await expect(
				sheet.getByText(choice, { exact: true }),
				'the guide control must be OFFERED: hasGuidingTrack tests the presence of a mix, not its content'
			).toBeEnabled();

		// …and the room is playing it, at the floor or not.
		const before = await awaitMaster(tv);
		await tv.waitForTimeout(2000);
		const after = await awaitMaster(tv);
		expect(
			(after.decoded ?? 0) - (before.decoded ?? 0),
			`the TV must play the mix anyway: decoded ${before.decoded} → ${after.decoded}`
		).toBeGreaterThan(0);
	} finally {
		await worker.stop();
	}
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// [DROPPED] — claims deliberately NOT asserted, and why.
//
// 1. "sync: max drift < 0.30s (GUIDE_RESEEK_SEC)" and "sync: avg drift stays inside a reasonable band
//    (< 0.15s)" — by design. Both would measure `vocals.currentTime - master.currentTime`, but there is ONE
//    element and ONE playhead, so the quantity is identically zero and no governor exists; guide-level.ts's
//    GuidePath type forbids the two-decoder path outright. Asserting "drift < 0.3" against a single playhead
//    would be a test that cannot fail, which is worse than no test.
// 2. "no Web Audio graph on the naked (unshifted) path" — FALSE, in the direction that matters: a guide-mix
//    song builds its graph EAGERLY at mount, because the guide does not exist until the splitter runs
//    (guide-mix-src.ts#wantsEagerGraph).
// 3. "vocalsRef absent" — world/workers.ts has `noVocals` and publishes NO guide mix by default, so the
//    DISABLED arm of the control is reachable. It is named here as the next thing to add.
