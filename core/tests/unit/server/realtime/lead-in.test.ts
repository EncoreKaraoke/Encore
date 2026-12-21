// DL-OWN-22 (04 TV-78, 03 D-37 Intro timing): a song whose first sung line is 3 s or more in starts with its intro,
// and T-03 hands it to T-04 2 s before that line, on the same playhead. A short lead-in, a tap-only room, a duet
// whose partner is not ready and a room with no TV keep the count.
import { expect, jest, test } from 'bun:test';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry } from '$lib/contract';
import type { HubDeps } from '$lib/server/realtime/hub';
import { createPlayback } from '$lib/server/realtime/playback-cmd';
import { handlePlayerCommand, leadInEndsAt } from '$lib/server/realtime/player';
import { firstLineOf, firstLineSec, warmLeadIn } from '$lib/server/realtime/lead-in';
import { buildRoomSnapshot } from '$lib/server/realtime/room-snapshot';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { createSigner } from '$lib/server/signed-token';
import { AuthoritativeState } from '$lib/server/state/store';
import { factsFor, nothingSung, WARMUP } from './room-facts';

const doc = (start: number) => ({ lines: [{ start, end: start + 2, text: 'la la', words: [] }] });
const store = (files: Record<string, unknown>) => ({
	get: async (ref: string) => (ref in files ? new Response(JSON.stringify(files[ref])).body : null)
});

const media = (id: string, lyricsRef: string, lyricsOffsetMs?: number): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 120,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	lyricsRef,
	...(lyricsOffsetMs !== undefined && { lyricsOffsetMs }),
	songProfile: EMPTY_SONG_PROFILE
});

/** Theo's song (`m`) first in the line; Theo's phone shows Start. `partner`: Ana joined, and `online` who is here. */
async function room(
	m: Media,
	opts: { autoStartSec?: number; online?: string[]; partner?: boolean; tv?: boolean } = {}
) {
	await warmLeadIn(store({ 'lyrics/long.json': doc(8), 'lyrics/short.json': doc(2) }), m);
	const state = new AuthoritativeState();
	const entry: QueueEntry = {
		id: 'theo',
		mediaId: m.id,
		singerId: 'theo',
		status: 'queued',
		rotationSeq: 0,
		addedAt: 1,
		...(opts.partner && { partnerId: 'ana', duet: { state: 'joined' as const } })
	};
	state.hydrate([entry], null);
	let now = 1_000_000;
	const published: string[] = [];
	const deps: HubDeps = {
		state,
		publish: (e) => void published.push(e.type),
		mediaById: new Map([[m.id, m]]),
		actorSingerId: 'jo',
		now: () => now,
		showsStart: (ids) => ids.includes('theo'),
		...(opts.online && { listOnline: () => opts.online! }),
		...(opts.tv !== undefined && { tvConnected: () => opts.tv! }),
		partyStarted: () => true,
		roomGate: () => ({ ok: true }),
		getSettings: () =>
			({ room: { autoStartSec: opts.autoStartSec ?? 5 } }) as ReturnType<NonNullable<HubDeps['getSettings']>>
	};
	const tick = (ms: number) => {
		now += ms;
		jest.advanceTimersByTime(ms);
	};
	// The room's `now`, its lead-in fact read as `room.ts` reads it.
	const shown = () =>
		buildRoomSnapshot(
			{ type: 'queue:sync', rev: state.rev, entries: [...state.entries], media: [m] },
			state.playback,
			factsFor({
				roomId: 'r1',
				code: 'ABC123',
				viewer: undefined,
				tvStatus: 'ok',
				now,
				cheers: EMPTY_CHEERS,
				leadIn: leadInEndsAt(deps) !== null,
				started: true,
				canKey: true,
				cap: 20,
				phase: WARMUP,
				recap: nothingSung(0)
			})
		).now;
	return { state, deps, tick, published, now: shown };
}

function withFakeTimers(body: () => Promise<void>): () => Promise<void> {
	return async () => {
		jest.useFakeTimers();
		try {
			await body();
		} finally {
			jest.useRealTimers();
		}
	};
}

test('the first line start is the earliest timed line, with the song offset applied', async () => {
	expect(firstLineOf(doc(8))).toBe(8);
	expect(firstLineOf({ lines: [] })).toBeNull();
	const m = media('off', 'lyrics/long.json', -500);
	await warmLeadIn(store({ 'lyrics/long.json': doc(8) }), m);
	expect(firstLineSec(m)).toBe(7.5);
	expect(firstLineSec(media('none', 'lyrics/unread.json'))).toBeNull();
});

test(
	'a 3 s+ lead-in plays with the intro; T-04 takes it 2 s before the first line, with no new playback',
	withFakeTimers(async () => {
		const r = await room(media('m1', 'lyrics/long.json'));
		handlePlayerCommand({ cmd: 'play' }, r.deps);
		expect(r.state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: true, introUntil: null });
		expect(r.state.playback.startedAt).toBe(1_000_000);
		expect(leadInEndsAt(r.deps)).toBe(1_006_000);
		const head = r.state.headRev;
		// A Start sent now moves nothing: the song already started, as after the other phone's Start (#5135).
		const playback = createPlayback(
			createSigner(undefined, () => 1_000_000),
			() => 1_000_000
		);
		expect(playback.run({ op: 'play.resume' }, { ...r.deps, actorSingerId: 'theo' })).toMatchObject({
			code: 'stale'
		});
		expect(r.state.headRev).toBe(head);
		r.published.length = 0;
		r.tick(6_000);
		expect(leadInEndsAt(r.deps)).toBeNull();
		expect(r.published).toEqual(['playback:state']);
		expect(r.state.headRev).toBe(head);
	})
);

test(
	'`now` carries the first line only over the lead-in: not on the count path, and not after a Restart',
	withFakeTimers(async () => {
		const r = await room(media('m1', 'lyrics/long.json'));
		handlePlayerCommand({ cmd: 'play' }, r.deps);
		expect(r.now()?.firstLineSec).toBe(8);
		r.tick(1_000);
		handlePlayerCommand({ cmd: 'restart', entryId: 'theo' }, r.deps);
		expect(r.state.playback).toMatchObject({ isPlaying: true, positionSec: 0 });
		expect(leadInEndsAt(r.deps)).toBeNull();
		expect(r.now()?.firstLineSec).toBeUndefined();

		const count = await room(media('m2', 'lyrics/short.json'));
		handlePlayerCommand({ cmd: 'play' }, count.deps);
		expect(count.now()?.state).toBe('intro');
		expect(count.now()?.firstLineSec).toBeUndefined();
	})
);

test(
	'a pause in the lead-in hands the stage to T-04 at once',
	withFakeTimers(async () => {
		const r = await room(media('m1', 'lyrics/long.json'));
		handlePlayerCommand({ cmd: 'play' }, r.deps);
		r.tick(1_000);
		handlePlayerCommand({ cmd: 'pause' }, r.deps);
		expect(leadInEndsAt(r.deps)).toBeNull();
	})
);

test(
	'a short lead-in, a tap-only room and a partner not ready keep the count',
	withFakeTimers(async () => {
		const short = await room(media('m2', 'lyrics/short.json'));
		handlePlayerCommand({ cmd: 'play' }, short.deps);
		expect(short.state.playback).toMatchObject({ isPlaying: false, introUntil: 1_005_000 });
		expect(leadInEndsAt(short.deps)).toBeNull();

		const tap = await room(media('m3', 'lyrics/long.json'), { autoStartSec: 0 });
		handlePlayerCommand({ cmd: 'play' }, tap.deps);
		expect(tap.state.playback.isPlaying).toBe(false);

		const duet = await room(media('m4', 'lyrics/long.json'), { partner: true, online: ['theo'] });
		handlePlayerCommand({ cmd: 'play' }, duet.deps);
		expect(duet.state.playback.isPlaying).toBe(false);
		expect(leadInEndsAt(duet.deps)).toBeNull();
	})
);

test(
	'with no TV the lead-in song holds in its intro, as #4683 says, and plays to nobody',
	withFakeTimers(async () => {
		const r = await room(media('m5', 'lyrics/long.json'), { tv: false });
		handlePlayerCommand({ cmd: 'play' }, r.deps);
		expect(r.state.playback).toMatchObject({ isPlaying: false, introUntil: 1_005_000 });
		expect(leadInEndsAt(r.deps)).toBeNull();
		r.tick(6_000);
		expect(r.state.playback.isPlaying).toBe(false);
	})
);
