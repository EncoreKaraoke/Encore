// #4147: a core restart kept the song on stage but dropped two things the room is told about it. "Paused by Jo" (D-05)
// came back as a pause nobody sent, since `pausedBy` was not saved; it is now (`playback_state.paused_by`). And the TV's
// start (`startedId`, which lets phones say "You're up") is memory only, with nothing re-arming its wait at boot, so a
// song singing with no TV back never confirmed. `resumeWait` now waits again for a playing song's start.
import { expect, jest, test } from 'bun:test';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry } from '$lib/contract';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { hydrate } from '$lib/server/db/migrate';
import type { HubDeps } from '$lib/server/realtime/hub';
import { handlePlayerCommand, handleTelemetry, resumeWait, START_CONFIRM_MS } from '$lib/server/realtime/player';
import { buildRoomSnapshot } from '$lib/server/realtime/room-snapshot';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { AuthoritativeState } from '$lib/server/state/store';
import { entryOfRow, sqlitePersistence } from '$lib/server/state/persistence-repository';
import { factsFor, nothingSung, WARMUP } from '../realtime/room-facts';

const media: Media = {
	id: 'm1',
	source: 'youtube',
	sourceRef: 'x',
	title: 'm1',
	durationSec: 120,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/m1-instrumental.flac',
	songProfile: EMPTY_SONG_PROFILE
};
const e = (id: string, i: number): QueueEntry => ({
	id,
	mediaId: 'm1',
	singerId: id,
	status: 'queued',
	rotationSeq: i,
	addedAt: i + 1
});

function box() {
	const db = seedRows(migratedDb(), { media: ['m1'], rooms: ['room'] });
	const mediaById = new Map([['m1', media]]);
	const deps = (state: AuthoritativeState, tv: boolean, actorSingerId?: string): HubDeps => ({
		state,
		publish: () => {},
		mediaById,
		actorSingerId,
		now: () => 1_000_000,
		stageHeld: () => false,
		partyStarted: () => true,
		tvConnected: () => tv,
		roomGate: () => ({ ok: true })
	});
	const state = new AuthoritativeState(sqlitePersistence(db, 'room'), 0);
	state.hydrate([e('theo', 0), e('jo', 1)], null);
	/** A new process: a fresh state hydrated from what the write-behind flushed. */
	const reboot = () => {
		state.flushNow();
		const after = new AuthoritativeState(sqlitePersistence(db, 'room'), 0);
		const { entries, playback } = hydrate(db, 'room');
		after.hydrate(entries.map(entryOfRow), playback);
		return after;
	};
	return { state, deps, reboot, mediaById };
}

function withFakeTimers(body: () => void): void {
	jest.useFakeTimers();
	try {
		body();
	} finally {
		jest.useRealTimers();
	}
}

test('"Paused by Jo" outlives a restart', () => {
	const b = box();
	handlePlayerCommand({ cmd: 'play' }, b.deps(b.state, true));
	handlePlayerCommand({ cmd: 'pause' }, b.deps(b.state, true, 'jo'));
	const after = b.reboot();
	expect(after.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: false, pausedBy: 'jo' });
	const snap = buildRoomSnapshot(
		{ type: 'queue:sync', rev: after.rev, entries: [...after.entries], media: [...b.mediaById.values()] },
		after.playback,
		factsFor({
			roomId: 'room',
			code: 'ABC123',
			viewer: undefined,
			tvStatus: 'ok',
			now: 1_000_000,
			cheers: EMPTY_CHEERS,
			started: true,
			canKey: true,
			cap: 20,
			phase: WARMUP,
			recap: nothingSung(0)
		})
	);
	expect(snap.now?.pausedBy).toEqual({ singerId: 'jo' });
});

test('#5674: who else set the key outlives a restart, on `now.keyBy`', () => {
	const b = box();
	handlePlayerCommand({ cmd: 'play' }, b.deps(b.state, true));
	handlePlayerCommand({ cmd: 'key', semitones: 2, entryId: 'theo' }, b.deps(b.state, true, 'jo'));
	const after = b.reboot();
	expect(after.playback).toMatchObject({ keyShift: 2, keyBy: 'jo', guideBy: null });
	const snap = buildRoomSnapshot(
		{ type: 'queue:sync', rev: after.rev, entries: [...after.entries], media: [...b.mediaById.values()] },
		after.playback,
		factsFor({
			roomId: 'room',
			code: 'ABC123',
			viewer: undefined,
			tvStatus: 'ok',
			now: 1_000_000,
			cheers: EMPTY_CHEERS,
			started: true,
			canKey: true,
			cap: 20,
			phase: WARMUP,
			recap: nothingSung(0)
		})
	);
	expect(snap.now?.keyBy).toEqual({ singerId: 'jo' });
	expect(snap.now?.guideBy).toBeUndefined();
});

test("a song singing when core restarts is confirmed again: at once with no TV back, on the TV's start with one", () =>
	withFakeTimers(() => {
		const b = box();
		handlePlayerCommand({ cmd: 'play' }, b.deps(b.state, true));
		handleTelemetry({ positionSec: 0, started: true, entryId: 'theo' }, b.deps(b.state, true));
		expect(b.state.playback.startedId).toBe('theo');

		const noTv = b.reboot();
		expect(noTv.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: true });
		resumeWait(b.deps(noTv, false)); // what `bind` runs at boot, before any TV is back
		expect(noTv.playback.startedId).toBe('theo');

		const withTv = b.reboot();
		resumeWait(b.deps(withTv, true));
		expect(withTv.playback.startedId ?? null).toBeNull(); // waiting for the TV's frame
		handleTelemetry({ positionSec: 42, playing: true, entryId: 'theo' }, b.deps(withTv, true));
		expect(withTv.playback.startedId).toBe('theo');

		const silentTv = b.reboot();
		resumeWait(b.deps(silentTv, true));
		jest.advanceTimersByTime(START_CONFIRM_MS);
		expect(silentTv.playback.startedId).toBe('theo'); // the fallback, as for any start
	}));
