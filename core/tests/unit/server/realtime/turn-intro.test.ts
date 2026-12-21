// ENC-API-137 (D-37), part 2: the intro. A song whose singer holds a phone that shows Start waits for it; Start
// (`play.resume`) plays it, the server starts it at the end of the countdown, and "Move us later" lets the next turn
// through. With no such phone a song starts at once, as before. Plus remembered per song, `now.canKey`, and who
// paused (D-05, `now.pausedBy`).
import { expect, jest, test } from 'bun:test';
import { EMPTY_SONG_PROFILE, parseClientFrame, type Media, type QueueEntry } from '$lib/contract';
import type { UndoToken } from '$lib/contract/ops';
import type { HubDeps } from '$lib/server/realtime/hub';
import { runLineCmd } from '$lib/server/realtime/line-cmd';
import { createLineUndo } from '$lib/server/realtime/line-undo';
import { createPlayback } from '$lib/server/realtime/playback-cmd';
import {
	callingNow,
	HOLD_FALLBACK_MS,
	handlePlayerCommand,
	handleTelemetry,
	TAP_ONLY_START_SEC
} from '$lib/server/realtime/player';
import { inIntro } from '$lib/server/realtime/stage-room';
import { warmLeadIn } from '$lib/server/realtime/lead-in';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import type { RoomGate } from '$lib/server/rooms/room-gate';
import { createSigner } from '$lib/server/signed-token';
import { AuthoritativeState } from '$lib/server/state/store';
import { factsFor, nothingSung, WARMUP } from './room-facts';

const media = (id: string, lyricsRef?: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 120,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	...(lyricsRef && { lyricsRef }),
	songProfile: EMPTY_SONG_PROFILE
});
/** A lyrics file whose first sung line is 8 s in: the lead-in path's (DL-OWN-22). */
const LEAD_REF = 'lyrics/turn-intro-lead.json';

const LOCKED = {
	ok: false,
	code: 'locked',
	host: { by: { singerId: 'alex' }, since: '2026-12-05T22:00:00.000Z', locks: ['playback'], all: false }
} as RoomGate;

/** Theo (Ana joined as his partner), then Jo, then Bo. `start` is who holds a phone that shows Start. */
function room(
	opts: {
		start?: string[];
		autoStartSec?: number;
		callWaitSec?: number;
		locked?: boolean;
		partyStarted?: boolean;
		host?: string;
		/** Who holds a live phone (`listOnline`), read live, so a test can bring someone back. */
		online?: string[];
		/** #5161: a TV shows T-03, and who reads away. */
		tv?: boolean;
		away?: string[];
		/** Only Theo's turn in the line. */
		solo?: boolean;
		/** Theo's turn is a room song. */
		forRoom?: boolean;
		/** Theo's song has an 8 s lead-in (warm `LEAD_REF` first). */
		leadIn?: boolean;
	} = {}
) {
	const state = new AuthoritativeState();
	const e = (id: string, singerId: string, i: number, over: Partial<QueueEntry> = {}): QueueEntry => ({
		id,
		mediaId: 'm1',
		singerId,
		status: 'queued',
		rotationSeq: i,
		addedAt: i + 1,
		...over
	});
	const theo = e('theo', 'theo', 0, {
		partnerId: 'ana',
		duet: { state: 'joined' },
		...(opts.forRoom && { forRoom: true as const })
	});
	state.hydrate(opts.solo ? [theo] : [theo, e('jo', 'jo', 1), e('bo', 'bo', 2)], null);
	const mediaById = new Map([
		['m1', media('m1', opts.leadIn ? LEAD_REF : undefined)],
		['m2', media('m2')],
		['m3', media('m3')]
	]);
	/** The night is ending (D-23) while `on`. */
	const held = { on: false };
	/** The room's TV is connected while `on`. */
	const tv = { on: true };
	let now = 1_000_000;
	const as = (actorSingerId: string): HubDeps => ({
		state,
		publish: () => {},
		mediaById,
		actorSingerId,
		now: () => now,
		tvConnected: () => tv.on,
		showsStart: (ids) => ids.some((id) => (opts.start ?? []).includes(id)),
		tvShowsIntro: () => opts.tv ?? false,
		singerAway: (id) => (opts.away ?? []).includes(id),
		...(opts.online && { listOnline: () => [...opts.online!] }),
		partyStarted: () => opts.partyStarted ?? true,
		stageHeld: () => held.on,
		roomGate: (control) => (opts.locked && control === 'playback' ? LOCKED : { ok: true }),
		isHost: () => opts.host === actorSingerId,
		getSettings: () =>
			({
				room: { autoStartSec: opts.autoStartSec ?? 5, callWaitSec: opts.callWaitSec ?? 5 }
			}) as ReturnType<NonNullable<HubDeps['getSettings']>>
	});
	const playback = createPlayback(
		createSigner(undefined, () => now),
		() => now
	);
	const snap = () => {
		const sync: Sync = {
			type: 'queue:sync',
			rev: state.rev,
			entries: [...state.entries],
			media: [...mediaById.values()]
		};
		return buildRoomSnapshot(
			sync,
			state.playback,
			factsFor({
				roomId: 'r1',
				code: 'ABC123',
				viewer: undefined,
				tvStatus: 'ok',
				now,
				cheers: EMPTY_CHEERS,
				started: true,
				canKey: true,
				cap: 20,
				phase: WARMUP,
				recap: nothingSung(0)
			})
		);
	};
	const tick = (ms: number) => {
		now += ms;
		jest.advanceTimersByTime(ms);
	};
	return { state, as, playback, snap, tick, held, tv };
}

/** Run `body` on a fake clock, restoring the real one whatever happens. */
function withFakeTimers(body: () => void): void {
	jest.useFakeTimers();
	try {
		body();
	} finally {
		jest.useRealTimers();
	}
}

test('with no phone that shows Start, a song starts at once, as it always has', () => {
	const r = room();
	handlePlayerCommand({ cmd: 'play' }, r.as('theo'));
	expect(r.state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: true, introUntil: null });
	expect(r.snap().now?.state).toBe('playing');
});

test("#5161: with no phone showing Start, the TV calls the singer for the room's 5 s before the song starts", () =>
	withFakeTimers(() => {
		const r = room({ tv: true });
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		expect(r.state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: false });
		expect(r.state.playback.introUntil).toBe(1_005_000);
		expect(r.snap().now?.state).toBe('intro');
		r.tick(4_999);
		expect(r.state.playback.isPlaying).toBe(false);
		r.tick(1);
		expect(r.state.playback).toMatchObject({ isPlaying: true, introUntil: null });
	}));

test("#5161: the call lasts the room's callWaitSec, and 0 plays the song at once", () =>
	withFakeTimers(() => {
		const r = room({ tv: true, callWaitSec: 20 });
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		expect(r.state.playback.introUntil).toBe(1_020_000);
		r.tick(19_999);
		expect(r.state.playback.isPlaying).toBe(false);
		r.tick(1);
		expect(r.state.playback.isPlaying).toBe(true);
		for (const over of [{}, { start: ['theo', 'ana'], away: ['theo', 'ana'] }]) {
			const off = room({ tv: true, callWaitSec: 0, ...over });
			handlePlayerCommand({ cmd: 'play' }, off.as('jo'));
			// Off: no call; an away Start-phone singer keeps the old countdown.
			expect(off.state.playback.introUntil).toBe('start' in over ? 1_005_000 : null);
		}
	}));

test('#5161: a singer whose Start phone reads away is called for callWaitSec, not the countdown', () =>
	withFakeTimers(() => {
		const r = room({ tv: true, start: ['theo', 'ana'], away: ['theo', 'ana'], callWaitSec: 12 });
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		expect(r.state.playback.introUntil).toBe(1_012_000);
		r.tick(5_000);
		expect(inIntro(r.as('jo'), 'theo')).toBe(true);
		// One of the two here is enough for the usual countdown.
		const one = room({ tv: true, start: ['theo'], away: ['ana'] });
		handlePlayerCommand({ cmd: 'play' }, one.as('jo'));
		expect(one.state.playback.introUntil).toBe(1_005_000);
	}));

test("#5161: during the call the singer's returning Start plays it, and so does the host's play", () =>
	withFakeTimers(() => {
		const back = room({ tv: true });
		handlePlayerCommand({ cmd: 'play' }, back.as('jo'));
		back.tick(3_000);
		expect(back.playback.run({ op: 'play.resume' }, back.as('theo'))).toEqual({ ok: true });
		expect(back.state.playback).toMatchObject({ isPlaying: true, introUntil: null, startedAt: 1_003_000 });

		const hosted = room({ tv: true, host: 'bo' });
		handlePlayerCommand({ cmd: 'play' }, hosted.as('jo'));
		expect(hosted.playback.run({ op: 'play.resume' }, hosted.as('bo'))).toMatchObject({ ok: true });
		expect(hosted.state.playback.isPlaying).toBe(true);
	}));

test('#5161 (DL-BLD-315): callingNow holds through the call, and is false once a phone shows Start or it plays', () =>
	withFakeTimers(() => {
		const start: string[] = [];
		const away: string[] = [];
		const r = room({ tv: true, start, away });
		const deps = r.as('jo');
		expect(callingNow(deps)).toBe(false);
		handlePlayerCommand({ cmd: 'play' }, deps);
		expect(callingNow(deps)).toBe(true);
		// Theo's phone shows Start: the call reads answered at once, the count runs on.
		start.push('theo');
		expect(callingNow(deps)).toBe(false);
		// Away again with Start on screen is a call too, as beginIntro has it.
		away.push('theo', 'ana');
		expect(callingNow(deps)).toBe(true);
		r.tick(5_000);
		expect(r.state.playback.isPlaying).toBe(true);
		expect(callingNow(deps)).toBe(false);
		// A Start countdown is never a call.
		const counted = room({ tv: true, start: ['theo'] });
		handlePlayerCommand({ cmd: 'play' }, counted.as('jo'));
		expect(inIntro(counted.as('jo'), 'theo')).toBe(true);
		expect(callingNow(counted.as('jo'))).toBe(false);
	}));

test('#5161: now.calling is sent only while the room reads the call', () => {
	const r = room({ tv: true });
	handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
	const sync: Sync = { type: 'queue:sync', rev: r.state.rev, entries: [...r.state.entries], media: [media('m1')] };
	const base = factsFor({
		roomId: 'r1',
		code: 'ABC123',
		viewer: undefined,
		tvStatus: 'ok' as const,
		now: 0,
		cheers: EMPTY_CHEERS,
		started: true,
		canKey: true,
		cap: 20,
		phase: WARMUP,
		recap: nothingSung(0)
	});
	expect(buildRoomSnapshot(sync, r.state.playback, { ...base, calling: true }).now?.calling).toBe(true);
	expect(buildRoomSnapshot(sync, r.state.playback, base).now).not.toHaveProperty('calling');
});

test('#5161: no call with no TV showing intros, or with nobody behind the turn', () => {
	for (const r of [room(), room({ tv: true, solo: true })]) {
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		expect(r.state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: true, introUntil: null });
	}
});

test('#5161: an away Start-phone singer on the last turn or a room song keeps the countdown, as before', () => {
	for (const over of [{ solo: true }, { forRoom: true }]) {
		const r = room({ tv: true, start: ['theo', 'ana'], away: ['theo', 'ana'], ...over });
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		expect(r.state.playback.introUntil).toBe(1_005_000);
	}
});

test('#5161: the lead-in rides the Start countdown only; a call waits its time with the song at 0', async () => {
	const lyrics = { lines: [{ start: 8, end: 10, text: 'la la', words: [] }] };
	await warmLeadIn({ get: async () => new Response(JSON.stringify(lyrics)).body }, { lyricsRef: LEAD_REF });
	const started = room({ tv: true, start: ['theo'], leadIn: true });
	handlePlayerCommand({ cmd: 'play' }, started.as('jo'));
	expect(started.state.playback).toMatchObject({ isPlaying: true, introUntil: null, startedAt: 1_000_000 });
	for (const over of [{}, { start: ['theo', 'ana'], away: ['theo', 'ana'] }]) {
		const called = room({ tv: true, leadIn: true, ...over });
		handlePlayerCommand({ cmd: 'play' }, called.as('jo'));
		expect(called.state.playback).toMatchObject({ isPlaying: false, startedAt: null });
		expect(called.state.playback.introUntil).toBe(1_005_000);
	}
});

test('#5161: a room song with no Start phone is never called: it starts at once, away or not', () => {
	for (const away of [[], ['theo', 'ana']]) {
		const r = room({ tv: true, forRoom: true, away });
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		expect(r.state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: true, introUntil: null });
	}
});

test('a singer with a Start phone gets an intro; Start plays it, stamps startedAt and sends no notice', () =>
	withFakeTimers(() => {
		const r = room({ start: ['theo'] });
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		expect(r.state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: false, introUntil: 1_005_000 });
		expect(r.snap().now).toMatchObject({ state: 'intro', startedAt: null });
		r.tick(1_000);
		// Ana is his joined partner, so Start is hers to send too.
		expect(r.playback.run({ op: 'play.resume' }, r.as('ana'))).toEqual({ ok: true });
		expect(r.state.playback).toMatchObject({ isPlaying: true, introUntil: null, startedAt: 1_001_000 });
		expect(r.snap().now).toMatchObject({ state: 'playing', startedAt: new Date(1_001_000).toISOString() });
		// The countdown's own timer finds nothing to start.
		r.tick(10_000);
		expect(r.state.playback.isPlaying).toBe(true);
	}));

test('at the end of the countdown the server starts the song itself; "tap only" waits the longest countdown', () =>
	withFakeTimers(() => {
		const five = room({ start: ['theo'] });
		handlePlayerCommand({ cmd: 'play' }, five.as('jo'));
		five.tick(4_999);
		expect(inIntro(five.as('jo'), 'theo')).toBe(true);
		five.tick(1);
		expect(five.state.playback).toMatchObject({ isPlaying: true, introUntil: null });

		const tap = room({ start: ['theo'], autoStartSec: 0 });
		handlePlayerCommand({ cmd: 'play' }, tap.as('jo'));
		tap.tick(TAP_ONLY_START_SEC * 1000 - 1);
		expect(tap.state.playback.isPlaying).toBe(false);
		tap.tick(1);
		expect(tap.state.playback.isPlaying).toBe(true);
	}));

test('a duet whose partner is not ready starts nothing by itself; back, the countdown runs again (G-24, #5162)', () =>
	withFakeTimers(() => {
		const online = ['theo', 'jo', 'bo'];
		const r = room({ start: ['theo'], online });
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		expect(inIntro(r.as('jo'), 'theo')).toBe(true);
		// Theo's phone shows "Ana isn't ready." with no count, so the room's countdown starts nothing either.
		r.tick(5_000);
		r.tick(20_000);
		expect(r.state.playback.isPlaying).toBe(false);
		expect(inIntro(r.as('jo'), 'theo')).toBe(true);
		// Ana is back: the countdown runs from the start, and the song then starts itself as any intro does.
		online.push('ana');
		r.tick(1_000);
		expect(r.state.playback).toMatchObject({ isPlaying: false, introUntil: 1_026_000 + 5_000 });
		r.tick(5_000);
		expect(r.state.playback).toMatchObject({ isPlaying: true, introUntil: null });
	}));

test('the partner-not-ready wait is bounded: one more "tap only" countdown, then the song starts (#5162)', () =>
	withFakeTimers(() => {
		const r = room({ start: ['theo'], online: ['theo', 'jo', 'bo'] });
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		r.tick(5_000);
		r.tick(TAP_ONLY_START_SEC * 1000 - 1);
		expect(inIntro(r.as('jo'), 'theo')).toBe(true);
		r.tick(1);
		expect(r.state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: true, introUntil: null });
	}));

test("from the wait, the lead's Sing it solo is allowed and runs the countdown again (G-24, #5162)", () =>
	withFakeTimers(() => {
		const r = room({ start: ['theo'], online: ['theo', 'jo', 'bo'] });
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		r.tick(5_000);
		expect(runLineCmd('s1', { op: 'duet.leave', turnId: 'theo' }, r.as('theo'), { now: 0 })).toEqual({ ok: true });
		expect(r.state.entries.find((e) => e.id === 'theo')).toMatchObject({ partnerId: null, duet: null });
		r.tick(1_000);
		expect(r.state.playback).toMatchObject({ isPlaying: false, introUntil: 1_006_000 + 5_000 });
		r.tick(5_000);
		expect(r.state.playback).toMatchObject({ isPlaying: true, introUntil: null });
	}));

test("with Ana here, the lead's Sing it solo over her stays refused while on stage (DL-BLD-62)", () =>
	withFakeTimers(() => {
		const r = room({ start: ['theo'], online: ['theo', 'ana', 'jo', 'bo'] });
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		expect(runLineCmd('s1', { op: 'duet.leave', turnId: 'theo' }, r.as('theo'), { now: 0 }).ok).toBe(false);
	}));

test('from the wait on the last turn, Move us later is refused (stale) and the song stays in its intro', () =>
	withFakeTimers(() => {
		const r = room({ start: ['theo'], online: ['theo', 'jo', 'bo'] });
		r.state.hydrate([r.state.entries.find((e) => e.id === 'theo')!], null);
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		r.tick(5_000);
		expect(runLineCmd('m1', { op: 'line.let-others-first', turnId: 'theo' }, r.as('theo'), { now: 0 })).toEqual({
			ok: false,
			code: 'stale'
		});
		expect(inIntro(r.as('jo'), 'theo')).toBe(true);
	}));

test('a duet with neither phone here starts at the end of the countdown: a phone asleep never stalls the room', () =>
	withFakeTimers(() => {
		const r = room({ start: ['theo'], online: ['jo', 'bo'] });
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		r.tick(5_000);
		expect(r.state.playback).toMatchObject({ isPlaying: true, introUntil: null });
	}));

test('Start on someone else’s song asks for the playback control', () =>
	withFakeTimers(() => {
		const r = room({ start: ['theo'], locked: true });
		handlePlayerCommand({ cmd: 'play' }, r.as('theo'));
		expect(r.playback.run({ op: 'play.resume' }, r.as('jo'))).toEqual({ ok: false, code: 'locked' });
		expect(r.playback.run({ op: 'play.resume' }, r.as('theo'))).toEqual({ ok: true });
	}));

test('Move us later: the turn in its intro goes behind the next one, whose intro begins', () =>
	withFakeTimers(() => {
		const r = room({ start: ['theo', 'jo'] });
		handlePlayerCommand({ cmd: 'play' }, r.as('theo'));
		expect(runLineCmd('m1', { op: 'line.let-others-first', turnId: 'theo' }, r.as('bo'), { now: 0 })).toEqual({
			ok: false,
			code: 'not_yours'
		});
		expect(runLineCmd('m2', { op: 'line.let-others-first', turnId: 'theo' }, r.as('ana'), { now: 0 })).toEqual({
			ok: true,
			letThrough: 'jo'
		});
		expect(r.state.playback.currentEntryId).toBe('jo');
		expect(r.snap().now?.state).toBe('intro');
		expect(r.snap().turns.map((t) => t.id)).toEqual(['theo', 'bo']);
		// Once the song plays, it is no longer an intro to move.
		r.playback.run({ op: 'play.resume' }, r.as('jo'));
		expect(runLineCmd('m3', { op: 'line.let-others-first', turnId: 'jo' }, r.as('jo'), { now: 0 }).ok).toBe(false);
	}));

test("#5343: once the duet has started, the partner's Move us later is too late (stale), as the singer's is", () =>
	withFakeTimers(() => {
		const r = room({ start: ['theo'] });
		handlePlayerCommand({ cmd: 'play' }, r.as('theo'));
		r.playback.run({ op: 'play.resume' }, r.as('theo'));
		for (const who of ['ana', 'theo'])
			expect(runLineCmd(`late-${who}`, { op: 'line.let-others-first', turnId: 'theo' }, r.as(who), { now: 0 })).toEqual(
				{ ok: false, code: 'stale' }
			);
	}));

test("#5340: Move us later lets someone else through, never the duet's own singers' next turns", () =>
	withFakeTimers(() => {
		const r = room({ start: ['theo', 'bo'] });
		const [duet, , bo] = r.state.entries;
		const own = (id: string, singerId: string, rotationSeq: number) => ({ ...bo!, id, singerId, rotationSeq });
		r.state.hydrate([duet!, own('theo2', 'theo', 1), own('ana2', 'ana', 2), { ...bo!, rotationSeq: 3 }], null);
		handlePlayerCommand({ cmd: 'play' }, r.as('theo'));
		expect(runLineCmd('m1', { op: 'line.let-others-first', turnId: 'theo' }, r.as('theo'), { now: 0 })).toEqual({
			ok: true,
			letThrough: 'bo'
		});
		expect(r.state.playback.currentEntryId).toBe('bo');
		// With only their own behind, there is nobody to let go first.
		const s = room({ start: ['theo'] });
		s.state.hydrate([s.state.entries[0]!, { ...s.state.entries[1]!, id: 'ana2', singerId: 'ana' }], null);
		handlePlayerCommand({ cmd: 'play' }, s.as('theo'));
		expect(runLineCmd('m2', { op: 'line.let-others-first', turnId: 'theo' }, s.as('ana'), { now: 0 })).toEqual({
			ok: false,
			code: 'stale'
		});
	}));

test('Move us later with nobody behind to let through is stale, and nothing moves', () =>
	withFakeTimers(() => {
		const r = room({ start: ['theo'] });
		r.state.hydrate([r.state.entries.find((e) => e.id === 'theo')!], null);
		handlePlayerCommand({ cmd: 'play' }, r.as('theo'));
		expect(runLineCmd('m1', { op: 'line.let-others-first', turnId: 'theo' }, r.as('theo'), { now: 0 })).toEqual({
			ok: false,
			code: 'stale'
		});
		expect(inIntro(r.as('theo'), 'theo')).toBe(true);
	}));

test('now.startedAt is stamped on every start: the song after a failure (TV resume or timer), and a play after a pause', () =>
	withFakeTimers(() => {
		// Theo's song fails: Jo's waits for the notice, not started yet.
		const r = room();
		handlePlayerCommand({ cmd: 'play' }, r.as('theo'));
		handleTelemetry({ entryId: 'theo', positionSec: 0, failed: true }, r.as('theo'));
		expect(r.state.playback).toMatchObject({ currentEntryId: 'jo', isPlaying: false, startedAt: null });
		r.tick(500);
		handleTelemetry({ entryId: 'jo', positionSec: 0, resume: true }, r.as('jo'));
		expect(r.state.playback).toMatchObject({ isPlaying: true, startedAt: 1_000_500 });
		expect(r.snap().now?.startedAt).toBe(new Date(1_000_500).toISOString());

		// The same, released by the timer when the TV never says resume.
		const t = room();
		handlePlayerCommand({ cmd: 'play' }, t.as('theo'));
		handleTelemetry({ entryId: 'theo', positionSec: 0, failed: true }, t.as('theo'));
		t.tick(HOLD_FALLBACK_MS);
		expect(t.state.playback).toMatchObject({
			currentEntryId: 'jo',
			isPlaying: true,
			startedAt: 1_000_000 + HOLD_FALLBACK_MS
		});

		// A pause in the intro ends it; the play after it starts the song and stamps it.
		const p = room({ start: ['theo'] });
		handlePlayerCommand({ cmd: 'play' }, p.as('jo'));
		handlePlayerCommand({ cmd: 'pause' }, p.as('theo'));
		p.tick(2_000);
		handlePlayerCommand({ cmd: 'play' }, p.as('theo'));
		expect(p.state.playback).toMatchObject({ isPlaying: true, introUntil: null, startedAt: 1_002_000 });
		// A later pause and play keep the first start.
		handlePlayerCommand({ cmd: 'pause' }, p.as('theo'));
		p.tick(1_000);
		handlePlayerCommand({ cmd: 'play' }, p.as('theo'));
		expect(p.state.playback.startedAt).toBe(1_002_000);
	}));

test("#4641: someone else's Pause or Restart in the intro keeps the singer's Start; their own Resume is it", () =>
	withFakeTimers(() => {
		const r = room({ start: ['theo'] });
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		r.tick(2_000);
		// Jo pauses Theo's intro: paused, and the countdown is gone.
		r.playback.run({ op: 'play.pause' }, r.as('jo'));
		expect(r.snap().now).toMatchObject({ state: 'paused', pausedBy: { singerId: 'jo' } });
		r.tick(10_000);
		expect(r.state.playback.isPlaying).toBe(false);
		// Jo's Resume puts it back in its intro, with a whole countdown. It played nothing, so it says nothing.
		expect(r.playback.run({ op: 'play.resume' }, r.as('jo'))).toEqual({ ok: true });
		expect(r.state.playback).toMatchObject({ isPlaying: false, introUntil: 1_017_000, startedAt: null });
		expect(r.snap().now?.state).toBe('intro');
		// Jo's Restart in the intro: still the intro, its countdown again from now. It played nothing either, so it
		// says nothing (#4698).
		r.tick(1_000);
		expect(r.playback.run({ op: 'play.restart' }, r.as('jo'))).toEqual({ ok: true });
		expect(r.state.playback).toMatchObject({ isPlaying: false, introUntil: 1_018_000, positionSec: 0 });
		// A Restart after a pause in the intro, too.
		r.playback.run({ op: 'play.pause' }, r.as('jo'));
		expect(r.playback.run({ op: 'play.restart' }, r.as('jo'))).toEqual({ ok: true });
		expect(r.snap().now).toMatchObject({ state: 'intro', startedAt: null });
		// The earlier countdowns start nothing; the last one does.
		r.tick(4_999);
		expect(inIntro(r.as('jo'), 'theo')).toBe(true);
		r.tick(1);
		expect(r.state.playback).toMatchObject({ isPlaying: true, introUntil: null, startedAt: 1_018_000 });

		// A seek in a paused intro holds through another guest's Resume: back in the intro, at the seek.
		const sought = room({ start: ['theo'] });
		handlePlayerCommand({ cmd: 'play' }, sought.as('bo'));
		sought.playback.run({ op: 'play.pause' }, sought.as('jo'));
		sought.playback.run({ op: 'play.seek', turnId: 'theo', toSec: 30 }, sought.as('jo'));
		expect(sought.playback.run({ op: 'play.resume' }, sought.as('jo'))).toEqual({ ok: true });
		expect(sought.state.playback).toMatchObject({ isPlaying: false, positionSec: 30, startedAt: null });
		expect(sought.snap().now?.state).toBe('intro');

		// Another guest's Resume in a running intro starts nothing either: the countdown runs on. The host's starts it now.
		const run = room({ start: ['theo'], host: 'bo' });
		handlePlayerCommand({ cmd: 'play' }, run.as('jo'));
		run.tick(1_000);
		expect(run.playback.run({ op: 'play.resume' }, run.as('jo'))).toEqual({ ok: true });
		expect(run.state.playback).toMatchObject({ isPlaying: false, introUntil: 1_005_000, startedAt: null });
		run.tick(1_000);
		expect(run.playback.run({ op: 'play.resume' }, run.as('bo'))).toEqual({ ok: true });
		expect(run.state.playback).toMatchObject({ isPlaying: true, introUntil: null, startedAt: 1_002_000 });

		// After a pause in the intro, the host's Resume starts the song too; another guest's went back to the intro, above.
		const hosted = room({ start: ['theo'], host: 'bo' });
		handlePlayerCommand({ cmd: 'play' }, hosted.as('jo'));
		hosted.playback.run({ op: 'play.pause' }, hosted.as('jo'));
		hosted.tick(1_000);
		expect(hosted.playback.run({ op: 'play.resume' }, hosted.as('bo'))).toMatchObject({ ok: true });
		expect(hosted.state.playback).toMatchObject({ isPlaying: true, introUntil: null, startedAt: 1_001_000 });

		// A Restart in the intro once no phone shows Start any more plays the song at once, so it says so.
		const phones = ['theo'];
		const gone = room({ start: phones });
		handlePlayerCommand({ cmd: 'play' }, gone.as('jo'));
		phones.length = 0;
		expect(gone.playback.run({ op: 'play.restart' }, gone.as('jo'))).toEqual({
			ok: true,
			notice: { key: 'notice.restart', turnId: 'theo' }
		});
		expect(gone.state.playback).toMatchObject({ isPlaying: true, introUntil: null, positionSec: 0 });

		// The singer's own Resume after a pause in the intro is their Start, a joined partner's too.
		const own = room({ start: ['theo'] });
		handlePlayerCommand({ cmd: 'play' }, own.as('jo'));
		own.playback.run({ op: 'play.pause' }, own.as('jo'));
		expect(own.playback.run({ op: 'play.resume' }, own.as('ana'))).toMatchObject({ ok: true });
		expect(own.state.playback).toMatchObject({ isPlaying: true, introUntil: null, startedAt: 1_000_000 });
		// Once the song has started, a pause and someone else's Resume just play it on.
		own.playback.run({ op: 'play.pause' }, own.as('jo'));
		expect(own.playback.run({ op: 'play.resume' }, own.as('jo'))).toEqual({
			ok: true,
			notice: { key: 'notice.play', turnId: 'theo' }
		});
		expect(own.state.playback).toMatchObject({ isPlaying: true, introUntil: null, startedAt: 1_000_000 });
	}));

test('Start before the party has started is `starting`; a second Start of the same song is `stale`', () =>
	withFakeTimers(() => {
		const early = room({ start: ['theo'], partyStarted: false });
		handlePlayerCommand({ cmd: 'play' }, early.as('theo'));
		expect(early.playback.run({ op: 'play.resume' }, early.as('theo'))).toEqual({
			ok: false,
			code: 'starting',
			detail: { reason: 'not-started' }
		});

		// Theo and Ana's duet: Theo's Start wins, Ana's arrives second and reads stale.
		const r = room({ start: ['theo'] });
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		expect(r.playback.run({ op: 'play.resume' }, r.as('theo'))).toEqual({ ok: true });
		expect(r.playback.run({ op: 'play.resume' }, r.as('ana'))).toEqual({ ok: false, code: 'stale' });
		// A resume after a pause is still a resume.
		r.playback.run({ op: 'play.pause' }, r.as('theo'));
		expect(r.playback.run({ op: 'play.resume' }, r.as('theo'))).toMatchObject({ ok: true });
	}));

test('Move us later has an Undo: the turn back on stage in its intro while the one let through is still in its intro', () =>
	withFakeTimers(() => {
		const r = room({ start: ['theo', 'jo'] });
		const undo = createLineUndo(
			createSigner(undefined, () => 1_000_000),
			() => 1_000_000
		);
		handlePlayerCommand({ cmd: 'play' }, r.as('theo'));
		const moved = runLineCmd('m1', { op: 'line.let-others-first', turnId: 'theo' }, r.as('theo'), { now: 0 });
		expect(moved).toEqual({ ok: true, letThrough: 'jo' });
		const token = undo.introLaterToken('theo', 'jo', r.state.stageTurns, 'theo');
		expect(token.kind).toBe('move');
		// Only the one who moved it may take it back.
		expect(undo.undo(token, 'u1', r.as('bo'))).toEqual({ ok: false, code: 'undo_expired' });
		expect(undo.undo(token, 'u2', r.as('theo'))).toEqual({ ok: true });
		expect(r.state.playback.currentEntryId).toBe('theo');
		expect(r.snap().now?.state).toBe('intro');
		expect(r.snap().turns.map((t) => t.id)).toEqual(['jo', 'bo']);
		expect(undo.undo(token, 'u3', r.as('theo'))).toEqual({ ok: false, code: 'undo_expired' });

		// Once the song let through has started, the moment has passed.
		runLineCmd('m2', { op: 'line.let-others-first', turnId: 'theo' }, r.as('theo'), { now: 0 });
		const late = undo.introLaterToken('theo', 'jo', r.state.stageTurns, 'theo');
		r.playback.run({ op: 'play.resume' }, r.as('jo'));
		expect(undo.undo(late, 'u4', r.as('theo'))).toEqual({ ok: false, code: 'undo_expired' });
		expect(r.state.playback.currentEntryId).toBe('jo');
	}));

test('while the night is ending, the intro countdown starts nothing', () =>
	withFakeTimers(() => {
		const r = room({ start: ['theo'] });
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		r.held.on = true;
		r.tick(10_000);
		expect(r.state.playback).toMatchObject({ isPlaying: false });
		expect(r.snap().now?.state).toBe('intro');
		// End the night undone: the countdown, long past, starts the song within a second.
		r.held.on = false;
		r.tick(1_000);
		expect(r.state.playback).toMatchObject({ isPlaying: true, introUntil: null });
	}));

test('#4683: with the TV gone, the countdown starts nothing; back, it counts down again; a skip ends the wait', () =>
	withFakeTimers(() => {
		const r = room({ start: ['theo'] });
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		r.tv.on = false;
		r.tick(60_000);
		expect(r.state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: false });
		expect(r.snap().now?.state).toBe('intro');
		// The TV is back: a fresh countdown, then the song.
		r.tv.on = true;
		r.tick(1_000);
		expect(r.state.playback).toMatchObject({ isPlaying: false, introUntil: 1_066_000 });
		r.tick(5_000);
		expect(r.state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: true, introUntil: null });

		const skipped = room({ start: ['theo'] });
		handlePlayerCommand({ cmd: 'play' }, skipped.as('jo'));
		skipped.tv.on = false;
		skipped.tick(10_000);
		expect(skipped.playback.run({ op: 'play.skip', turnId: 'theo' }, skipped.as('jo'))).toMatchObject({ ok: true });
		expect(skipped.state.playback.currentEntryId).toBe('jo');
	}));

test("#4683: with the TV gone, the singer's own Start still plays the song at once", () =>
	withFakeTimers(() => {
		const r = room({ start: ['theo'] });
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		r.tv.on = false;
		r.tick(10_000);
		expect(r.playback.run({ op: 'play.resume' }, r.as('theo'))).toEqual({ ok: true });
		expect(r.state.playback).toMatchObject({ isPlaying: true, introUntil: null, startedAt: 1_010_000 });
		r.tick(10_000);
		expect(r.state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: true });
	}));

test('#5161, #5513: with no TV a Start-less turn holds at its start, not called; back, it plays', () =>
	withFakeTimers(() => {
		// With no TV connected no screen shows T-03, so the room reads `tvShowsIntro` false.
		const r = room({ away: ['theo', 'ana'] });
		r.tv.on = false;
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		expect(r.state.playback).toMatchObject({ isPlaying: false, startedAt: null, introUntil: 1_000_000 });
		r.tv.on = true;
		r.tick(1_000);
		expect(r.state.playback).toMatchObject({ isPlaying: true, startedAt: 1_001_000 });
	}));

test('#5513: a song that comes on stage with no TV holds at its start, with no Start phone too', () =>
	withFakeTimers(() => {
		// No phone shows Start: held at 0, then it plays as soon as the TV is back, with no countdown.
		const r = room();
		r.tv.on = false;
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		expect(r.state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: false, startedAt: null });
		r.tick(60_000);
		expect(r.state.playback).toMatchObject({ isPlaying: false, positionSec: 0 });
		r.tv.on = true;
		r.tick(1_000);
		expect(r.state.playback).toMatchObject({ isPlaying: true, introUntil: null, startedAt: 1_061_000 });

		// A Start phone: it counts down once the TV is back.
		const counted = room({ start: ['theo'] });
		counted.tv.on = false;
		handlePlayerCommand({ cmd: 'play' }, counted.as('jo'));
		counted.tick(10_000);
		counted.tv.on = true;
		counted.tick(1_000);
		expect(counted.state.playback).toMatchObject({ isPlaying: false, introUntil: 1_016_000 });

		// The singer's Start ends the hold.
		const started = room();
		started.tv.on = false;
		handlePlayerCommand({ cmd: 'play' }, started.as('jo'));
		started.tick(3_000);
		expect(started.playback.run({ op: 'play.resume' }, started.as('theo'))).toEqual({ ok: true });
		expect(started.state.playback).toMatchObject({ isPlaying: true, startedAt: 1_003_000 });

		// So does a skip: the next song holds in its turn.
		const skipped = room();
		skipped.tv.on = false;
		handlePlayerCommand({ cmd: 'play' }, skipped.as('jo'));
		skipped.tick(3_000);
		expect(skipped.playback.run({ op: 'play.skip', turnId: 'theo' }, skipped.as('jo'))).toMatchObject({ ok: true });
		expect(skipped.state.playback).toMatchObject({ currentEntryId: 'jo', isPlaying: false });
	}));

test('Pick another and the Undo of a skip stamp now.startedAt for the song they start', () =>
	withFakeTimers(() => {
		// Theo's song fails as it starts; his Pick another plays at once, from now.
		const r = room();
		handlePlayerCommand({ cmd: 'play' }, r.as('theo'));
		handleTelemetry({ entryId: 'theo', positionSec: 0, failed: true }, r.as('theo'));
		r.tick(700);
		expect(runLineCmd('s1', { op: 'line.swap', turnId: 'theo', songId: 'm2' }, r.as('theo'), { now: 0 }).ok).toBe(true);
		expect(r.state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: true, startedAt: 1_000_700 });

		// Bo skips Theo's song, then takes it back: Theo's song is on again, stamped at the Undo, not at its first start.
		// (Bo, not Jo: Jo is next, and a skip that starts your own turn has no Undo, #4639.)
		r.tick(300);
		const skipped = r.playback.run({ op: 'play.skip', turnId: 'theo' }, r.as('bo'));
		expect(skipped).toMatchObject({ ok: true });
		r.tick(1_000);
		const undo = (skipped as { undo: UndoToken }).undo;
		expect(r.playback.undo(undo, 'u1', r.as('bo'))).toEqual({ ok: true });
		expect(r.state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: true, startedAt: 1_002_000 });
	}));

test('remembered per song: an add with no key or guide gets the ones you last sang it with', () => {
	const r = room();
	const facts = {
		now: 0,
		rememberedKey: (singer: string, song: string) => (singer === 'jo' && song !== 'm1' ? -2 : 0),
		rememberedGuide: (singer: string, song: string) => (singer === 'jo' && song !== 'm1' ? 0.5 : null)
	};
	// Jo's own turn holds m1, so these are other songs (#5329).
	expect(runLineCmd('a1', { op: 'line.add', turnId: 'j2', songId: 'm2' }, r.as('jo'), facts)).toEqual({ ok: true });
	expect(r.state.entries.find((e) => e.id === 'j2')).toMatchObject({ keyShift: -2, guideLevel: 0.5 });
	// What the phone sends wins over the memory.
	runLineCmd('a2', { op: 'line.add', turnId: 'j3', songId: 'm3', keyShift: 1, guideLevel: 0 }, r.as('jo'), facts);
	expect(r.state.entries.find((e) => e.id === 'j3')).toMatchObject({ keyShift: 1, guideLevel: 0 });
});

test('now.canKey follows the room’s TV; a hello may say the phone shows Start, and nothing else', () => {
	const r = room();
	handlePlayerCommand({ cmd: 'play' }, r.as('theo'));
	const sync: Sync = { type: 'queue:sync', rev: 1, entries: [...r.state.entries], media: [media('m1')] };
	const facts = factsFor({
		roomId: 'r1',
		code: 'C',
		viewer: undefined,
		tvStatus: 'ok' as const,
		now: 0,
		cheers: EMPTY_CHEERS,
		started: true,
		canKey: true,
		cap: 20,
		phase: WARMUP,
		recap: nothingSung(0)
	});
	expect(buildRoomSnapshot(sync, r.state.playback, facts).now?.canKey).toBe(true);
	expect(buildRoomSnapshot(sync, r.state.playback, { ...facts, canKey: false }).now?.canKey).toBe(false);
	expect(parseClientFrame({ t: 'hello', start: true })).toEqual({ ok: true, frame: { t: 'hello', start: true } });
	expect(parseClientFrame({ t: 'hello', start: 'yes' })).toEqual({ ok: false, code: 'bad_request' });
});

test('D-05 (#2760): a pause names who sent it on now.pausedBy while it lasts; play, restart and the next song clear it', () => {
	const r = room();
	handlePlayerCommand({ cmd: 'play' }, r.as('theo'));
	expect(r.snap().now?.pausedBy).toBeUndefined();
	// Jo pauses Theo's song (the op path, as a phone sends it): the TV's band and the phones name Jo.
	expect(r.playback.run({ op: 'play.pause' }, r.as('jo'))).toMatchObject({ ok: true });
	expect(r.snap().now).toMatchObject({ state: 'paused', pausedBy: { singerId: 'jo' } });
	// Playing again clears it, so the next pause, by someone else, names them.
	handlePlayerCommand({ cmd: 'play' }, r.as('bo'));
	expect(r.snap().now?.pausedBy).toBeUndefined();
	expect(r.state.playback.pausedBy).toBeNull();
	handlePlayerCommand({ cmd: 'pause' }, r.as('bo'));
	expect(r.snap().now?.pausedBy).toEqual({ singerId: 'bo' });
	// A restart plays the song from 0: nobody has it paused any more.
	handlePlayerCommand({ cmd: 'restart', entryId: 'theo' }, r.as('bo'));
	expect(r.snap().now?.pausedBy).toBeUndefined();
	// Paused, then skipped: the next song starts with nobody named.
	handlePlayerCommand({ cmd: 'pause' }, r.as('jo'));
	handlePlayerCommand({ cmd: 'skip', entryId: 'theo' }, r.as('jo'));
	expect(r.state.playback).toMatchObject({ currentEntryId: 'jo', pausedBy: null });
	expect(r.snap().now?.pausedBy).toBeUndefined();
});

test('#4676: while the night is ending, a Resume, Restart or Start is refused, not acked with a notice', () =>
	withFakeTimers(() => {
		const r = room({ start: ['theo'] });
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		r.tick(1_000);
		expect(r.state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: false });
		r.held.on = true;
		const before = { ...r.state.playback };
		// Theo's Start in his intro, and Jo's Restart and Resume: none starts anything, so none is told to the room.
		for (const [who, op] of [
			['theo', { op: 'play.resume' }],
			['jo', { op: 'play.restart' }],
			['jo', { op: 'play.resume' }]
		] as const)
			expect(r.playback.run(op, r.as(who)), `${who} ${op.op}`).toEqual({ ok: false, code: 'room_ended' });
		expect(r.state.playback).toMatchObject({ isPlaying: false, introUntil: before.introUntil });
	}));

test('a second Pause of a song already paused reads stale, and "Paused by" keeps who paused it', () => {
	const r = room();
	handlePlayerCommand({ cmd: 'play' }, r.as('theo'));
	expect(r.playback.run({ op: 'play.pause' }, r.as('jo'))).toMatchObject({ ok: true, notice: { key: 'notice.pause' } });
	expect(r.playback.run({ op: 'play.pause' }, r.as('bo'))).toEqual({ ok: false, code: 'stale' });
	expect(r.state.playback.pausedBy).toBe('jo');
});

test('#4677: a skip’s Undo puts a paused song back paused, where it was, with "Paused by"', () => {
	const r = room();
	handlePlayerCommand({ cmd: 'play' }, r.as('theo'));
	handlePlayerCommand({ cmd: 'seek', entryId: 'theo', positionSec: 40 }, r.as('theo'));
	expect(r.playback.run({ op: 'play.pause' }, r.as('jo'))).toMatchObject({ ok: true });
	const skipped = r.playback.run({ op: 'play.skip', turnId: 'theo' }, r.as('bo'));
	const undo = (skipped as { undo: UndoToken }).undo;
	expect(r.playback.undo(undo, 'u1', r.as('bo'))).toEqual({ ok: true });
	expect(r.state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: false, positionSec: 40, pausedBy: 'jo' });
});

test('#4677: a skip’s Undo puts a song skipped in its intro back in its intro, from 0, for its singer’s Start', () =>
	withFakeTimers(() => {
		const r = room({ start: ['theo'] });
		handlePlayerCommand({ cmd: 'play' }, r.as('jo'));
		r.tick(1_000);
		const skipped = r.playback.run({ op: 'play.skip', turnId: 'theo' }, r.as('bo'));
		const undo = (skipped as { undo: UndoToken }).undo;
		r.tick(1_000);
		expect(r.playback.undo(undo, 'u1', r.as('bo'))).toEqual({ ok: true });
		expect(r.state.playback).toMatchObject({
			currentEntryId: 'theo',
			isPlaying: false,
			positionSec: 0,
			startedAt: null,
			introUntil: 1_007_000
		});
		expect(r.snap().now?.state).toBe('intro');
		// Theo's Start plays it, as in any intro.
		expect(r.playback.run({ op: 'play.resume' }, r.as('theo'))).toEqual({ ok: true });
		expect(r.state.playback).toMatchObject({ isPlaying: true, startedAt: 1_002_000 });
	}));
