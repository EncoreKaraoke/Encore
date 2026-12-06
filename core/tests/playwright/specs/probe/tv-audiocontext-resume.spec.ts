// TV AUDIOCONTEXT RESUME — does the new TV's AudioContext RUN with no gesture in the room, and if not, does it say so?
//
// WHY IT MATTERS: the key shifter is an AudioWorklet in the stage's graph, so a context that cannot run is a TV
// whose ± buttons are dead, or a silent one: the new TV (#2154's switch) builds its graph on the first song, whatever
// the key, and captures the element into it even while the context is suspended (stage/stageAudio.ts). What keeps a
// gestureless room from being silent is T-07, "Tap for sound", which the TV puts up while its context stays
// suspended (sound.ts). Both autoplay policies run SIDE BY SIDE, because granting autoplay grants the permission a
// real TV lacks (docs/E2E.md#autoplay), so the arms launch their own browsers rather than declare it per file, which
// Playwright only allows at file scope.
//
//   · GESTURELESS: the context stays suspended, so the TV shows T-07 rather than sit silent. One tap and the context
//     runs, T-07 goes, the song plays through the graph, and a +2 shift keeps it decoding. World/autoplay.ts's
//     `suspendAudioContext` stands in for the real TV here: headless Chromium builds every context 'running'.
//   · AUTOPLAY GRANTED must run: the context runs, the worklet is loaded, the element is captured, no T-07, and a +2
//     shift keeps the song decoding. Anything else there is the stage's own fault and not the policy's.
//
// The shift comes from a joined phone's own page (a bare Node socket has no session, so `not_joined` drops it).
//
// HOW "GESTURELESS" IS REACHED. Not by a flag: this Chromium ignores `--autoplay-policy` without it, grants
// `navigator.userActivation.hasBeenActive` within ~271ms of a cold load, and Playwright issues every `evaluate` with
// CDP `userGesture: true`. world/autoplay.ts re-imposes the policy in-page instead, and the arm asserts its premise.
//
// Dropped with the old TV: "at keyShift 0 the shifter builds nothing" (the new TV builds on the first song, by
// design), "the element is captured only into a running context" (the new TV captures it either way and asks for
// the tap instead), and the either-branch reading the old arm took because it could not suspend a context.
import { chromium, type Page } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { resolveChromium } from '../../world/chromium';
import { openBrowseFromHome } from '../../world/actors';
import { autoplayIsBlocked, requireActivationForPlayback } from '../../world/autoplay';
import { playedMedia, trackMedia, type MediaReading } from '../../world/media';
import { DEMO_LIBRARY } from '../../world/seed';
import {
	armGraphHook,
	readGraphState,
	sendPlayerCommand,
	serverPlayback,
	singTrack,
	TRACKS
} from './audio-probe-support';
import type { World } from '../../world/fixtures';

// A minute's song, so it is still playing by the time the arm's own browser has the TV up.
test.use({
	coreEnv: { ENCORE_PREVIEW_UI: '1' },
	demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: 60 })), { scope: 'test' }]
});

/** The stage's one song element (detached, so read through `trackMedia`), once it holds a src. */
async function awaitSong(tv: Page): Promise<MediaReading> {
	let seen: MediaReading[] = [];
	await expect
		.poll(async () => (seen = await playedMedia(tv)).some((m) => m.src), {
			timeout: 30_000,
			message: 'the TV never played a song element with a src'
		})
		.toBe(true);
	return seen.find((m) => m.src)!;
}

/** The config's own launch args, which a per-test launch must re-state: `launchOptions` is REPLACED, not merged,
 *  so an arm that forgets `executablePath` fails on Playwright's own version resolution. */
const BASE_ARGS = ['--no-sandbox', '--disable-gpu'];

const screenOf = (tv: Page) => tv.locator('main[data-ui="enc-tv"]').getAttribute('data-screen');

async function shiftUp(world: World, phone: Page): Promise<void> {
	await sendPlayerCommand(phone, { cmd: 'key', semitones: 2 });
	// PRECONDITION, and the one that is easy to fail silently: if the command never reached authoritative state,
	// every reading after it is of an unshifted TV.
	await expect
		.poll(async () => (await serverPlayback(world.baseURL)).state.keyShift, {
			timeout: 10_000,
			message: 'the +2 never reached playback state, so nothing downstream is about a shifted song'
		})
		.toBe(2);
}

test('gestureless — the TV asks for a tap, and after one the shifted song plays through a running graph', async ({
	world
}) => {
	const worker = await startFakeWorker(world);
	// Queued through the REAL phone UI: an invented singerId is rejected, which would leave the TV with no song.
	const phone = await world.openPhone('T17Gestureless');
	await openBrowseFromHome(phone);
	await singTrack(phone, world.baseURL, TRACKS.caroline);

	const browser = await chromium.launch({ executablePath: resolveChromium(), args: BASE_ARGS });
	try {
		const context = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 1920, height: 1080 } });
		await context.addCookies([world.tvCookie]);
		const tv: Page = await context.newPage();
		// Instrumented BEFORE any app script: reading `.state` after the fact cannot tell you whether a context was
		// ever created. The policy goes on in the same breath: a television grants no gesture.
		await armGraphHook(tv);
		await requireActivationForPlayback(tv, { gateAudioContext: true, suspendAudioContext: true });
		// After the policy, so a refused `play()` is still recorded: the policy's never calls the one before it.
		await trackMedia(tv);
		await tv.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
		expect(
			await autoplayIsBlocked(tv),
			'world/autoplay.ts is not in force, so this arm is not measuring a television that was never touched'
		).toBe(true);
		// THE INVARIANT: a context that cannot run is silence, so the TV says so.
		const main = tv.locator('main[data-ui="enc-tv"]');
		await expect(main, 'a suspended context with no T-07: a silent room nobody is told about').toHaveAttribute(
			'data-screen',
			'T-07',
			{ timeout: 30_000 }
		);
		await expect(main).toContainText('Tap for sound');
		expect((await readGraphState(tv))?.contextStates, 'the premise: the context is suspended').not.toContain(
			'running'
		);

		// One real tap, as a room gives it: the context runs, T-07 goes, and the song plays through the graph.
		await tv.mouse.click(960, 540);
		let graph = await readGraphState(tv);
		await expect
			.poll(
				async () => {
					graph = await readGraphState(tv);
					return (graph?.contextStates.includes('running') ?? false) && (graph?.sources.length ?? 0) >= 1;
				},
				{ timeout: 15_000, message: 'the tap never got the context running around the song' }
			)
			.toBe(true);
		await expect(main).not.toHaveAttribute('data-screen', 'T-07', { timeout: 10_000 });
		expect(graph?.worklets, 'the key shifter never loaded').toContain('encore-pitch-shift');
		const before = await awaitSong(tv);
		await shiftUp(world, phone);
		await tv.waitForTimeout(2000);
		const after = (await playedMedia(tv)).find((m) => m.src === before.src);
		expect(
			(after?.decoded ?? 0) - (before.decoded ?? 0),
			`the shifted song must keep decoding after the tap: decoded ${before.decoded} → ${after?.decoded}`
		).toBeGreaterThan(0);
	} finally {
		await browser.close();
		await worker.stop();
	}
});

test('autoplay granted — a +2 shift plays through a RUNNING graph that captures the element', async ({ world }) => {
	// NOT-A-TV, deliberately: this arm passes the flag the rest of the suite must never pass, so that a failure in the
	// gestureless arm above can be attributed to the policy rather than to the stage.
	const worker = await startFakeWorker(world);
	const phone = await world.openPhone('T17Granted');
	await openBrowseFromHome(phone);
	await singTrack(phone, world.baseURL, TRACKS.caroline);

	const browser = await chromium.launch({
		executablePath: resolveChromium(),
		args: [...BASE_ARGS, '--autoplay-policy=no-user-gesture-required']
	});
	try {
		const context = await browser.newContext({ baseURL: world.baseURL, viewport: { width: 1920, height: 1080 } });
		await context.addCookies([world.tvCookie]);
		const tv: Page = await context.newPage();
		await armGraphHook(tv);
		await trackMedia(tv);
		await tv.goto(`/tv?ui=next&room=${encodeURIComponent(world.code)}`);
		const before = await awaitSong(tv);
		await shiftUp(world, phone);

		let graph = await readGraphState(tv);
		// Both in the one poll: the context runs early in the build, and the capture comes last, past the worklet's
		// `addModule()` await, so `running` alone resolves on a graph that is merely unfinished.
		await expect
			.poll(
				async () => {
					graph = await readGraphState(tv);
					return (graph?.contextStates.includes('running') ?? false) && (graph?.sources.length ?? 0) >= 1;
				},
				{
					timeout: 15_000,
					message:
						'with autoplay granted the context must RUN and capture the element: a suspended or absent one here ' +
						'is the stage, since the permission a real TV lacks has been handed over explicitly.'
				}
			)
			.toBe(true);
		expect(graph?.worklets, 'the key shifter never loaded, so the ± cannot move the key').toContain(
			'encore-pitch-shift'
		);
		expect(await screenOf(tv), 'a running context with T-07 up asks for a tap nobody needs').not.toBe('T-07');
		// …and the room is still audible while shifted. A MEASUREMENT INTERVAL, not a workaround: decoded bytes are a
		// rate.
		await tv.waitForTimeout(2000);
		const after = (await playedMedia(tv)).find((m) => m.src === before.src);
		expect(
			(after?.decoded ?? 0) - (before.decoded ?? 0),
			`the shifted song must keep decoding: decoded ${before.decoded} → ${after?.decoded}`
		).toBeGreaterThan(0);
	} finally {
		await browser.close();
		await worker.stop();
	}
});
