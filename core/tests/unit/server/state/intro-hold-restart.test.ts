// #4087: a song in its intro (D-37) or held behind a failed song's notice (D-11) is persisted as `isPlaying: false`,
// and the timer that would start it (the countdown, the hold's fallback) lives in memory only. With the wait's end not
// saved, a core restart inside either window booted a room whose song on stage sat paused at 0 with nobody having
// paused it, and nothing ever started it. `playback_state.intro_until` / `held_until_ms` keep it, and `resumeWait` arms
// it again: once at boot (the room channel's `bind`), on a TV's hello (`onTvHello`) and from `reconcileOnReady`.
import { expect, jest, test } from 'bun:test';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry } from '$lib/contract';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { hydrate } from '$lib/server/db/migrate';
import type { HubDeps } from '$lib/server/realtime/hub';
import {
	handlePlayerCommand,
	handleTelemetry,
	onTvHello,
	reconcileOnReady,
	resumeWait
} from '$lib/server/realtime/player';
import { buildRoomSnapshot } from '$lib/server/realtime/room-snapshot';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { AuthoritativeState } from '$lib/server/state/store';
import { entryOfRow, sqlitePersistence } from '$lib/server/state/persistence-repository';
import { factsFor, nothingSung, WARMUP } from '../realtime/room-facts';

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 120,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});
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
	const mediaById = new Map([['m1', media('m1')]]);
	let now = 1_000_000;
	const depsFor = (state: AuthoritativeState, start: string[]): HubDeps => ({
		state,
		publish: () => {},
		mediaById,
		actorSingerId: 'jo',
		now: () => now,
		showsStart: (ids) => ids.some((id) => start.includes(id)),
		partyStarted: () => true,
		stageHeld: () => false,
		tvConnected: () => true,
		roomGate: () => ({ ok: true }),
		getSettings: () => ({ room: { autoStartSec: 5 } }) as ReturnType<NonNullable<HubDeps['getSettings']>>
	});
	/** A new process: a fresh state hydrated from what the write-behind flushed. */
	const reboot = () => {
		const state = new AuthoritativeState(sqlitePersistence(db, 'room'), 0);
		const { entries, playback } = hydrate(db, 'room');
		state.hydrate(entries.map(entryOfRow), playback);
		return state;
	};
	const state = new AuthoritativeState(sqlitePersistence(db, 'room'), 0);
	state.hydrate([e('theo', 0), e('jo', 1), e('bo', 2)], null);
	const snapOf = (s: AuthoritativeState) =>
		buildRoomSnapshot(
			{ type: 'queue:sync', rev: s.rev, entries: [...s.entries], media: [...mediaById.values()] },
			s.playback,
			factsFor({
				roomId: 'room',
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
	const tick = (ms: number) => {
		now += ms;
		jest.advanceTimersByTime(ms);
	};
	return { state, depsFor, reboot, snapOf, tick };
}

function withFakeTimers(body: () => void): void {
	jest.useFakeTimers();
	try {
		body();
	} finally {
		jest.useRealTimers();
	}
}

test('a restart during a song intro: after the countdown has long run out, the song is playing', () =>
	withFakeTimers(() => {
		const b = box();
		// Theo's phone shows Start, so his song waits in its intro for 5 s.
		handlePlayerCommand({ cmd: 'play' }, b.depsFor(b.state, ['theo']));
		expect(b.snapOf(b.state).now?.state).toBe('intro');
		b.state.flushNow();

		// Core restarts 1 s into the intro. Theo's phone is asleep in his pocket (no Start phone connected after boot).
		const after = b.reboot();
		reconcileOnReady(b.depsFor(after, [])); // the next room event after boot
		b.tick(60_000);

		expect(after.playback.currentEntryId).toBe('theo');
		// Nobody paused it, and the intro's countdown ran out a minute ago.
		expect(b.snapOf(after).now?.state).toBe('playing');
	}));

test('a restart during the hold after a failed song: past the hold fallback, the next song is playing', () =>
	withFakeTimers(() => {
		const b = box();
		const deps = b.depsFor(b.state, []);
		handlePlayerCommand({ cmd: 'play' }, deps);
		expect(b.state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: true });
		// The TV could not play Theo's song: Jo's song is on stage, held for the Skipped notice.
		handleTelemetry({ positionSec: 0, failed: true, entryId: 'theo' }, deps);
		expect(b.state.playback).toMatchObject({ currentEntryId: 'jo', isPlaying: false });
		b.state.flushNow();

		const after = b.reboot();
		reconcileOnReady(b.depsFor(after, []));
		b.tick(60_000);

		expect(after.playback.currentEntryId).toBe('jo');
		expect(after.playback.isPlaying).toBe(true);
	}));

test('a quiet room: with no event after boot, the boot call alone starts the song in its intro', () =>
	withFakeTimers(() => {
		const b = box();
		handlePlayerCommand({ cmd: 'play' }, b.depsFor(b.state, ['theo']));
		b.state.flushNow();
		const after = b.reboot();
		resumeWait(b.depsFor(after, [])); // what `bind` runs once at boot; no reconcileOnReady
		b.tick(60_000);
		expect(b.snapOf(after).now?.state).toBe('playing');
	}));

test("a quiet room: a TV's hello alone resumes the failure hold, and the held song starts", () =>
	withFakeTimers(() => {
		const b = box();
		const deps = b.depsFor(b.state, []);
		handlePlayerCommand({ cmd: 'play' }, deps);
		handleTelemetry({ positionSec: 0, failed: true, entryId: 'theo' }, deps);
		b.state.flushNow();
		const after = b.reboot();
		onTvHello(b.depsFor(after, [])); // no reconcileOnReady
		b.tick(60_000);
		expect(after.playback).toMatchObject({ currentEntryId: 'jo', isPlaying: true, heldUntilMs: null });
	}));

test('a pause inside either wait is a real pause: after a restart nothing starts the song', () =>
	withFakeTimers(() => {
		const b = box();
		handlePlayerCommand({ cmd: 'play' }, b.depsFor(b.state, ['theo']));
		handlePlayerCommand({ cmd: 'pause' }, b.depsFor(b.state, []));
		b.state.flushNow();
		const afterIntro = b.reboot();
		reconcileOnReady(b.depsFor(afterIntro, []));
		b.tick(60_000);
		expect(afterIntro.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: false, introUntil: null });

		const c = box();
		const deps = c.depsFor(c.state, []);
		handlePlayerCommand({ cmd: 'play' }, deps);
		handleTelemetry({ positionSec: 0, failed: true, entryId: 'theo' }, deps);
		handlePlayerCommand({ cmd: 'pause' }, deps);
		c.state.flushNow();
		const afterHold = c.reboot();
		reconcileOnReady(c.depsFor(afterHold, []));
		c.tick(60_000);
		expect(afterHold.playback).toMatchObject({ currentEntryId: 'jo', isPlaying: false, heldUntilMs: null });
	}));
