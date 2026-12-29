// P4 — TRANSPORT, SEEK AND POSITION TELEMETRY. Each arm carries a `T<n> ·` name, so a failure here
// matches the arm it was filed under.
//
// THE PHONE BAR IS ONLY AUTHORITATIVE AT PAUSE. `displayPos` interpolates from the last playback:state anchor
// plus a wall clock, so during PLAY it climbs perfectly even while telemetry is dropping. Every phone-bar
// reading below is therefore taken after an `isPlaying:false` broadcast.
//
// THE MASTER IS THE NEW TV'S ONE PLAYER: a detached `new Audio()` made on the first song and kept for the page
// (stage/page-audio.ts), so it is read through world/media.ts's play() record, never the DOM.
//
// See docs/E2E.md#proving-audio — every arm is anchored to the decoded byte counter, never to `paused` alone.
//
// EVERY ARM HERE IS A TRANSPORT ARM — pause, resume, seek, restart, skip — sent as the D-05 playback ops the
// drawer card's Playback buttons send (`transportTap`, `sendPlayerCommand`). The buttons themselves, their toasts
// and their locks are room-controls.spec's (H-05).
//
// THE PHONE'S CLOCK IS ON NOW'S SONG CARD (`/now`): a progress bar and the time left. Paused, it says who paused
// ("Paused by Alex") instead of a clock, so `phoneElapsed` below works elapsed out from those two, on a surface its
// caller has to open first.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome, transportTap } from '../../world/actors';
import { en } from '$lib/copy/en';
import { playedMedia, type MediaReading } from '../../world/media';
import { sendPlayerCommand, serverPlayback, singTrack, TRACKS, type ReadyMedia } from './audio-probe-support';
import type { Page } from '@playwright/test';
import type { World } from '../../world/fixtures';

const readMaster = async (tv: Page): Promise<MediaReading | null> => (await playedMedia(tv)).at(-1) ?? null;

/** Wait until the TV has played an element with a src; every reading downstream depends on it. */
async function awaitMaster(tv: Page, timeout = 30_000): Promise<MediaReading> {
	let last = null as MediaReading | null;
	await expect
		.poll(async () => (last = await readMaster(tv))?.src ?? '', {
			timeout,
			message: 'the TV never played an element with a src, so nothing can be measured'
		})
		.not.toBe('');
	return last!;
}

const CARD = '[data-region="song-card"]';

/** The drawer's song card, cold at `/now`. */
async function openCard(phone: Page): Promise<void> {
	if (new URL(phone.url()).pathname !== '/now') await phone.goto('/now');
	await phone.locator(CARD).waitFor({ state: 'visible', timeout: 15_000 });
}

/** "3:21" or the time left's "−3:21" (`formatRemaining`, rounded UP) in seconds. */
function parseClock(raw: string | null): number | null {
	const text = raw?.trim().replace(/^[−-]/, '');
	if (!text) return null;
	const parts = text.split(':').map(Number);
	if (parts.some((p) => !Number.isFinite(p))) return null;
	if (parts.length === 2) return parts[0]! * 60 + parts[1]!;
	if (parts.length === 3) return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
	return null;
}

/**
 * Elapsed on Now's song card, worked out from the progress bar's fraction and the time left, because a paused Now
 * spells who paused ("Paused by Alex"), not a clock: elapsed = left · p / (1 − p). It opens the card when it is not
 * up, and otherwise stays a bare read, because its caller polls it.
 */
async function phoneElapsed(phone: Page): Promise<{ text: string | null; seconds: number | null }> {
	if ((await phone.locator(CARD).count()) === 0) await openCard(phone);
	const leftText = await phone.locator(`${CARD} .time .left`).first().textContent();
	const p = Number(
		await phone
			.locator(`${CARD} .prog i`)
			.first()
			.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--p'))
	);
	const left = parseClock(leftText);
	const text = `left=${leftText?.trim()} p=${p}`;
	if (left === null || !Number.isFinite(p) || p >= 1) return { text, seconds: null };
	return { text, seconds: (left * p) / (1 - p) };
}

/**
 * Let the playhead reach `seconds` before acting on it. A PRECONDITION, not a dwell: "pause did not seek to 0"
 * and "the phone's clock did not reset to 0:00" are only distinguishable from a fresh start once the song has
 * genuinely got somewhere.
 */
async function awaitPlayhead(tv: Page, seconds: number): Promise<void> {
	await expect
		.poll(async () => (await readMaster(tv))?.currentTime ?? 0, {
			timeout: 15_000,
			message: `the playhead never reached ${seconds}s, so a held position could not be told from a reset one`
		})
		.toBeGreaterThan(seconds);
}

/**
 * The master once `ok` holds of it (#5467: in place of a dwell before each reading). `what` names the claim the reading
 * is for, so a timeout says which one never came.
 */
async function masterWhen(tv: Page, ok: (m: MediaReading) => boolean, what: string): Promise<MediaReading> {
	let last = null as MediaReading | null;
	await expect
		.poll(
			async () => {
				last = await readMaster(tv);
				return last ? ok(last) : false;
			},
			{ timeout: 15_000, message: what }
		)
		.toBe(true);
	return last!;
}

/** A skip, and the server on the next turn (or on none) before the next one is sent. */
async function skipOnce(world: World, phone: Page, from: string): Promise<void> {
	await transportTap(phone, 'skip');
	await expect
		.poll(async () => (await serverPlayback(world.baseURL)).state.currentEntryId, {
			timeout: 15_000,
			message: `the skip never moved the stage off ${from}`
		})
		.not.toBe(from);
}

interface Stage {
	worker: Awaited<ReturnType<typeof startFakeWorker>>;
	phones: Page[];
	tv: Page;
	media: ReadyMedia[];
	/** The master as it was when the stage settled into playing. */
	master: MediaReading;
}

/**
 * A room with `tracks` queued from `singers.length` phones and a TV that is really playing.
 *
 * THREE TRACKS where a test needs them: the transport target, the skip-to-next target, and headroom so the
 * out-of-bounds seek can consume one without emptying the queue before the last-song skip.
 */
async function stage(
	world: World,
	tracks: { title: string; q: string }[] = [TRACKS.caroline],
	singers = 1
): Promise<Stage> {
	const worker = await startFakeWorker(world);
	const phones: Page[] = [];
	for (let i = 0; i < singers; i++) phones.push(await world.openPhone(`P4${'AB'[i] ?? i}${i}`));
	for (const phone of phones) await openBrowseFromHome(phone);
	// openTv() gives the TV its sound (world/sound-on.ts); T-07's own path is p13's subject. The TV first: a song
	// that comes on stage with no TV holds at its start (#5513), and its singer's phone has no search to add the next.
	const tv = await world.openTv();
	const media: ReadyMedia[] = [];
	// Round-robin, so the credit-the-authenticated-singer path is exercised from more than one session.
	for (let i = 0; i < tracks.length; i++) {
		media.push(await singTrack(phones[i % phones.length]!, world.baseURL, tracks[i]!));
	}
	// Every arm below acts on a PLAYING song, so the stage is not settled until the decoder is running.
	let master = await awaitMaster(tv);
	await expect
		.poll(
			async () => {
				const m = await readMaster(tv);
				if (m) master = m;
				return m ? !m.paused && m.currentTime > 0.2 : false;
			},
			{ timeout: 20_000, message: 'the TV never started playing, so there is no transport to drive' }
		)
		.toBe(true);
	return { worker, phones, tv, media, master };
}

test('T0 · the TV mounts the instrumental and really plays it', async ({ world }) => {
	const { worker, tv } = await stage(world);
	try {
		const m0 = await awaitMaster(tv);
		expect(m0.src, `src=${m0.src}`).toContain('instrumental');
		// Both readings below are rates: the second is taken once the playhead has moved past 1 s from the first.
		const m1 = await masterWhen(tv, (m) => m.currentTime - m0.currentTime > 1.0, 'the playhead never moved 1 s');
		const dDecoded = (m1.decoded ?? 0) - (m0.decoded ?? 0);
		expect(
			dDecoded,
			`audio must be decoding for the transport to act on a playing song: decoded ${m0.decoded} → ` +
				`${m1.decoded} (+${dDecoded}) over the playhead's first second`
		).toBeGreaterThan(0);
		expect(
			m1.currentTime - m0.currentTime,
			`the playhead must advance against the wall clock: ${m0.currentTime.toFixed(2)} → ${m1.currentTime.toFixed(2)}`
		).toBeGreaterThan(1.0);
	} finally {
		await worker.stop();
	}
});

test('T1a/T1b/T3 · pause stops the master, holds the playhead, and the server says so', async ({ world }) => {
	const { worker, phones, tv } = await stage(world);
	const phone = phones[0]!;
	try {
		await awaitPlayhead(tv, 1.5);
		const beforePause = await awaitMaster(tv);
		await transportTap(phone, 'playPause');
		const afterPause = await masterWhen(tv, (m) => m.paused, 'T1a: the master never paused');
		expect(
			afterPause.paused,
			`T1a: paused=${afterPause.paused}, currentTime=${afterPause.currentTime.toFixed(2)}`
		).toBe(true);
		// T1b: a jump to 0 is the reload class of bug.
		expect(afterPause.currentTime, `T1b: after=${afterPause.currentTime.toFixed(2)}`).toBeGreaterThan(0.5);
		expect(
			Math.abs(afterPause.currentTime - beforePause.currentTime),
			`T1b: before=${beforePause.currentTime.toFixed(2)}, after=${afterPause.currentTime.toFixed(2)}`
		).toBeLessThan(2.5);

		// T3 · `pause` broadcasts playback:state with the CURRENT positionSec, so a server whose telemetry
		// frames were dropped would broadcast 0. Read over a raw socket, which needs no joined singer.
		const srv = await serverPlayback(world.baseURL);
		expect(
			srv.state.positionSec,
			`T3a: server.positionSec=${srv.state.positionSec}, tv.currentTime=${afterPause.currentTime.toFixed(2)}`
		).toBeGreaterThanOrEqual(1);
		expect(
			Math.abs(srv.state.positionSec - afterPause.currentTime),
			`T3a: server.positionSec=${srv.state.positionSec}, tv.currentTime=${afterPause.currentTime.toFixed(2)}`
		).toBeLessThan(3);
		expect(srv.state.isPlaying, `T3b: server.isPlaying=${srv.state.isPlaying}`).toBe(false);
	} finally {
		await worker.stop();
	}
});

test('T4 · both phones anchor their progress to the same paused position', async ({ world }) => {
	// TWO phones, because they derive from the SAME broadcast: a disagreement is a client anchoring locally.
	const { worker, phones, tv } = await stage(world, [TRACKS.caroline], 2);
	const [phone1, phone2] = phones as [Page, Page];
	try {
		await awaitPlayhead(tv, 1.5);
		await transportTap(phone1, 'playPause');
		const afterPause = await awaitMaster(tv);
		const srv = await serverPlayback(world.baseURL);
		// ONTO THE SONG CARD FIRST, both of them: the elapsed readout is spelled there and nowhere else on the phone.
		for (const phone of phones) await openCard(phone);
		// Waits for the pause broadcast to have REACHED both clients, rather than sleeping on a guess: the
		// reading is only authoritative once each phone has re-anchored.
		for (const [i, phone] of phones.entries()) {
			await expect
				.poll(async () => (await phoneElapsed(phone)).seconds ?? -1, {
					timeout: 10_000,
					message:
						`T4${i === 0 ? 'a' : 'b'}: phone${i + 1}'s progress bar reset to 0 on pause. ` +
						`server=${srv.state.positionSec}s, tv.currentTime=${afterPause.currentTime.toFixed(2)}`
				})
				.toBeGreaterThanOrEqual(1);
		}
		const p1 = await phoneElapsed(phone1);
		const p2 = await phoneElapsed(phone2);
		expect(
			Math.abs((p1.seconds ?? -1) - (p2.seconds ?? -99)),
			`T4c: both phones must show the same elapsed reading — phone1="${p1.text}" phone2="${p2.text}"`
		).toBeLessThanOrEqual(1);
	} finally {
		await worker.stop();
	}
});

test('T1c/T1d · resume picks up where the pause left off', async ({ world }) => {
	const { worker, phones, tv } = await stage(world);
	const phone = phones[0]!;
	try {
		await transportTap(phone, 'playPause');
		const afterPause = await masterWhen(tv, (m) => m.paused, 'the pause must land before the resume can be measured');

		await transportTap(phone, 'playPause');
		const afterResume = await masterWhen(
			tv,
			(m) => !m.paused && (m.decoded ?? 0) > (afterPause.decoded ?? 0),
			'T1c: the master never played and decoded again'
		);
		expect(afterResume.paused, `T1c: paused=${afterResume.paused}`).toBe(false);
		expect(
			(afterResume.decoded ?? 0) - (afterPause.decoded ?? 0),
			`T1c: the decoder must run again — decoded ${afterPause.decoded} → ${afterResume.decoded}`
		).toBeGreaterThan(0);
		expect(
			afterResume.currentTime,
			`T1d: paused at ${afterPause.currentTime.toFixed(2)}, resumed at ${afterResume.currentTime.toFixed(2)}`
		).toBeGreaterThanOrEqual(afterPause.currentTime - 0.3);
	} finally {
		await worker.stop();
	}
});

test('T2a/T2b · a seek lands on the target and playback continues from there', async ({ world }) => {
	const { worker, phones, tv } = await stage(world);
	const phone = phones[0]!;
	try {
		// NO SEEK CONTROL EXISTS on the phone, so the command goes over a raw `play.seek` op — the same server
		// path a control would use, plus the TV's jump-when-delta>1.5s handler.
		const seekTarget = 4;
		const from = await awaitMaster(tv);
		const sentAt = Date.now();
		await sendPlayerCommand(phone, { cmd: 'seek', positionSec: seekTarget });
		// The TV jumps (a >1.5 s delta, on the seekSec change): ahead of where playing alone could have got it since.
		const afterSeek = await masterWhen(
			tv,
			(m) => m.currentTime - from.currentTime > (Date.now() - sentAt) / 1000 + 1,
			`T2a: the TV never jumped toward ${seekTarget}s`
		);
		expect(
			Math.abs(afterSeek.currentTime - seekTarget),
			`T2a: currentTime=${afterSeek.currentTime.toFixed(2)}, target=${seekTarget}`
		).toBeLessThan(3);

		const afterSeekPlay = await masterWhen(
			tv,
			(m) => m.currentTime - afterSeek.currentTime > 1.0,
			'T2b: the playhead never moved on 1 s past the seek'
		);
		expect(
			(afterSeekPlay.decoded ?? 0) - (afterSeek.decoded ?? 0),
			`T2b: decoding must continue past the seek — decoded ${afterSeek.decoded} → ${afterSeekPlay.decoded}`
		).toBeGreaterThan(0);
		expect(
			afterSeekPlay.currentTime - afterSeek.currentTime,
			`T2b: currentTime ${afterSeek.currentTime.toFixed(2)} → ${afterSeekPlay.currentTime.toFixed(2)}`
		).toBeGreaterThan(1.0);
	} finally {
		await worker.stop();
	}
});

test('T2c · /media serves a mid-file 206, which is what makes seeking work at all', async ({ world }) => {
	// A MID-FILE SLICE is what a seek must fetch; `bytes=0-1` is the WebKit probe and would pass against a
	// route with no Range implementation at all. No browser is involved — the claim is about the route.
	const worker = await startFakeWorker(world);
	const phone = await world.openPhone('P4Range');
	await openBrowseFromHome(phone);
	try {
		const media = await singTrack(phone, world.baseURL, TRACKS.caroline);
		const res = await fetch(`${world.baseURL}/media/${media.instrumentalRef}`, {
			headers: { Range: 'bytes=100000-199999' }
		});
		const contentRange = res.headers.get('content-range') ?? '';
		const detail = `status=${res.status}, content-range=${contentRange}, accept-ranges=${res.headers.get('accept-ranges') ?? ''}`;
		expect(res.status, detail).toBe(206);
		expect(contentRange, detail).toMatch(/^bytes 100000-199999\//);
	} finally {
		await worker.stop();
	}
});

test('T7 · restart snaps the playhead to 0 and keeps decoding', async ({ world }) => {
	const { worker, phones, tv } = await stage(world);
	const phone = phones[0]!;
	try {
		// From ~4s the snap to 0 is past the TV's 1.5s jump threshold, so the jump fires. Waiting for the
		// playhead rather than sleeping for it: the claim needs a BEFORE that is genuinely past the threshold.
		await expect
			.poll(async () => (await readMaster(tv))?.currentTime ?? 0, {
				timeout: 15_000,
				message: 'the playhead never reached 2.5s, so a restart could not be distinguished from a no-op'
			})
			.toBeGreaterThan(2.5);
		const beforeRestart = await awaitMaster(tv);
		await transportTap(phone, 'restart');
		// Played on, the playhead only climbs from past 2.5 s; under 2 s it has snapped back.
		const afterRestart = await masterWhen(tv, (m) => m.currentTime < 2.0, 'T7a: the playhead never snapped back');
		expect(
			afterRestart.currentTime,
			`T7a: before=${beforeRestart.currentTime.toFixed(2)}, after=${afterRestart.currentTime.toFixed(2)}`
		).toBeLessThan(2.0);

		const restartPlaying = await masterWhen(
			tv,
			(m) => m.currentTime - afterRestart.currentTime > 0.4,
			'T7b: the playhead never moved on after the restart'
		);
		expect(
			(restartPlaying.decoded ?? 0) - (afterRestart.decoded ?? 0),
			`T7b: decoded ${afterRestart.decoded} → ${restartPlaying.decoded}`
		).toBeGreaterThan(0);
		expect(
			restartPlaying.currentTime - afterRestart.currentTime,
			`T7b: currentTime ${afterRestart.currentTime.toFixed(2)} → ${restartPlaying.currentTime.toFixed(2)}`
		).toBeGreaterThan(0.4);
	} finally {
		await worker.stop();
	}
});

test('T1e/T1f · skip advances to the next song and that song decodes', async ({ world }) => {
	const { worker, phones, tv } = await stage(world, [TRACKS.caroline, TRACKS.believin], 2);
	const phone = phones[0]!;
	try {
		const preSkip = await awaitMaster(tv);
		await transportTap(phone, 'skip');
		// The swap is a server broadcast plus a slot reassignment; poll for the new src rather than dwelling.
		await expect
			.poll(async () => (await readMaster(tv))?.src ?? '', {
				timeout: 15_000,
				message: `T1e: skip must advance to the next song. before=${preSkip.src}`
			})
			.not.toBe(preSkip.src);
		const afterSkip = await awaitMaster(tv);
		expect(afterSkip.src, `T1e: before=${preSkip.src}, after=${afterSkip.src}`).toContain('instrumental');

		const nextPlaying = await masterWhen(
			tv,
			(m) => !m.paused && (m.decoded ?? 0) > 24576,
			'T1f: the next song never decoded past its preload'
		);
		expect(
			nextPlaying.decoded ?? 0,
			`T1f: decoded=${nextPlaying.decoded}, paused=${nextPlaying.paused}, ` +
				`currentTime=${nextPlaying.currentTime.toFixed(2)} — a readyState-4 element sitting paused at ` +
				`currentTime 0 with only the initial preload burst (~24KB) decoded means the media loaded but was ` +
				`never played`
		).toBeGreaterThan(24576);
		expect(nextPlaying.paused, `T1f: paused=${nextPlaying.paused}`).toBe(false);
	} finally {
		await worker.stop();
	}
});

// #4538: a seek past the end parks the song at its end, paused; it is no skip, which Who can skip governs.
test('T2-oob · a seek beyond the duration must not advance the rotation', async ({ world }) => {
	const { worker, phones } = await stage(world, [TRACKS.caroline, TRACKS.believin, TRACKS.bohemian], 2);
	const phone = phones[0]!;
	try {
		const before = await serverPlayback(world.baseURL);
		expect(before.state.currentEntryId, 'there must be a current song to seek against').not.toBeNull();
		expect(before.state.isPlaying, 'the room must be playing for the seek to reach the element').toBe(true);

		await sendPlayerCommand(phone, { cmd: 'seek', positionSec: 9999 });
		// The advance, when it comes, is the TV's `ended` report: read the claim once it has come, or after 5 s with none.
		const current = async () => (await serverPlayback(world.baseURL)).state.currentEntryId;
		await expect
			.poll(current, { timeout: 5_000 })
			.not.toBe(before.state.currentEntryId)
			.catch(() => {});
		const after = await serverPlayback(world.baseURL);
		expect(
			after.state.currentEntryId,
			`before.current=${before.state.currentEntryId}, after.current=${after.state.currentEntryId}, ` +
				`isPlaying=${after.state.isPlaying} — expected: the seek is clamped or ignored; observed: the queue advanced`
		).toBe(before.state.currentEntryId);
	} finally {
		await worker.stop();
	}
});

test('T6 · skipping the last song returns the server to no-current', async ({ world }) => {
	const { worker, phones } = await stage(world, [TRACKS.caroline, TRACKS.believin], 2);
	const phone = phones[0]!;
	try {
		// DRAIN EVERY REMAINING TURN by skipping, so "the last song" is genuinely the last one: one processed
		// song can carry several turns, and a single skip would advance INTO the waiting one — correct rotation,
		// but currentEntryId stays set and the no-current assertion fires a phantom failure.
		for (let i = 0; i < 6; i++) {
			const { state } = await serverPlayback(world.baseURL);
			if (!state.currentEntryId) break;
			await skipOnce(world, phone, state.currentEntryId);
		}
		const srv = await serverPlayback(world.baseURL);
		expect(
			srv.state.currentEntryId,
			`T6a: currentEntryId=${srv.state.currentEntryId}, isPlaying=${srv.state.isPlaying}`
		).toBeNull();
		expect(srv.state.isPlaying, `T6b: isPlaying=${srv.state.isPlaying}`).toBe(false);
	} finally {
		await worker.stop();
	}
});

test('T5 · there is NO transport at all when there is nothing to play', async ({ world }) => {
	/* A STRONGER CLAIM THAN "each control is `disabled`": a disabled filled play button would be the brightest
	   element on an idle screen and do nothing. On a drained room the drawer's song card reads "Nothing's on yet"
	   and has no Playback group at all, not a disabled one, and the pill no Clap. The Now bar must still be
	   ATTACHED, because the bottom of the screen is still navigation. */
	const { worker, phones, tv } = await stage(world, [TRACKS.caroline], 1);
	const phone = phones[0]!;
	try {
		for (let i = 0; i < 6; i++) {
			const { state } = await serverPlayback(world.baseURL);
			if (!state.currentEntryId) break;
			await skipOnce(world, phone, state.currentEntryId);
		}
		expect((await serverPlayback(world.baseURL)).state.currentEntryId, 'the room must be drained first').toBeNull();
		// Waits for the emptiness to have REACHED the phone: the card's copy is derived from the room the client
		// holds, so reading it before the broadcast lands measures the previous room.
		await openCard(phone);
		await expect(
			phone.locator(`${CARD} :is(h2, h3)`).first(),
			'T5a: a drained room reads "Nobody\'s singing"'
		).toHaveText(en.nowbar.nobody, { timeout: 10_000 });
		expect(
			await phone.locator(CARD).getByRole('group', { name: 'Playback' }).count(),
			'T5b: an idle card has no transport to dispatch into the void'
		).toBe(0);
		expect(
			await phone
				.locator('[data-region="nowbar"]')
				.getByRole('button', { name: /^Clap for/ })
				.count(),
			'T5b: an idle pill has no Clap'
		).toBe(0);
		// T5c on Discover: a phone's Now page (`/now`, ENC-NGNOW-001) has no bar of its own.
		await phone.goto('/');
		await expect(
			phone.locator('[data-region="nowbar"]'),
			'T5c: the Now bar holds the bottom of the screen on a drained room'
		).toHaveCount(1);
		// The stage agrees: with nothing current nothing plays. The new TV keeps its one element for the page, so
		// the claim is that it is silent, not that it is gone.
		await expect
			.poll(async () => (await readMaster(tv))?.paused ?? true, {
				timeout: 5_000,
				message: 'the TV still plays a song after the room drained'
			})
			.toBe(true);
	} finally {
		await worker.stop();
	}
});
