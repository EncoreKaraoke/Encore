// #4192: a TV plays on through a core restart, and its redial's snapshot must not pull it back to the saved second.
// `playback_state.position_at` keeps when the saved position was true (the TV's last report, less the fraction the
// floored `position_sec` dropped), so after boot the playhead runs on from it, as it does across a redial (#4191).
import { expect, jest, test } from 'bun:test';
import { EMPTY_SONG_PROFILE, type QueueEntry } from '$lib/contract';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { hydrate } from '$lib/server/db/migrate';
import type { HubDeps } from '$lib/server/realtime/hub';
import { handlePlayerCommand, handleTelemetry } from '$lib/server/realtime/player';
import { buildRoomSnapshot } from '$lib/server/realtime/room-snapshot';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { playheadSec } from '$lib/playhead';
import { AuthoritativeState } from '$lib/server/state/store';
import { entryOfRow, sqlitePersistence } from '$lib/server/state/persistence-repository';
import { factsFor, nothingSung, WARMUP } from '../realtime/room-facts';

const MEDIA = {
	id: 'm1',
	source: 'youtube' as const,
	sourceRef: 'x',
	title: 'm1',
	durationSec: 120,
	stemStatus: 'ready' as const,
	lyricsStatus: 'ready' as const,
	instrumentalRef: 'derived/stems/m1-instrumental.flac',
	songProfile: EMPTY_SONG_PROFILE
};
const JO: QueueEntry = { id: 'jo', mediaId: 'm1', singerId: 'jo', status: 'queued', rotationSeq: 0, addedAt: 1 };

function box() {
	const db = seedRows(migratedDb(), { media: ['m1'], rooms: ['room'] });
	const mediaById = new Map([['m1', MEDIA]]);
	let now = 1_000_000;
	const depsFor = (state: AuthoritativeState): HubDeps => ({
		state,
		publish: () => {},
		mediaById,
		actorSingerId: 'jo',
		now: () => now,
		partyStarted: () => true,
		stageHeld: () => false,
		tvConnected: () => true,
		roomGate: () => ({ ok: true })
	});
	const reboot = () => {
		const state = new AuthoritativeState(sqlitePersistence(db, 'room'), 0);
		const { entries, playback } = hydrate(db, 'room');
		state.hydrate(entries.map(entryOfRow), playback);
		return state;
	};
	const state = new AuthoritativeState(sqlitePersistence(db, 'room'), 0);
	state.hydrate([JO], null);
	/** Where the room's snapshot says the song is, read when it is built. */
	const heard = (s: AuthoritativeState) => {
		const snap = buildRoomSnapshot(
			{ type: 'queue:sync', rev: s.rev, entries: [...s.entries], media: [MEDIA] },
			s.playback,
			factsFor({
				roomId: 'room',
				code: 'ABC123',
				viewer: undefined,
				tvStatus: 'ok',
				now,
				cheers: EMPTY_CHEERS,
				positionAt: s.positionAt,
				started: true,
				canKey: true,
				cap: 20,
				phase: WARMUP,
				recap: nothingSung(0)
			})
		);
		return playheadSec(snap.now, now);
	};
	return { state, depsFor, reboot, heard, later: (ms: number) => void (now += ms) };
}

function withFakeTimers(body: () => void): void {
	jest.useFakeTimers();
	try {
		body();
	} finally {
		jest.useRealTimers();
	}
}

test("a restart mid-song: the TV's redial is told where its song is now, not the saved second", () =>
	withFakeTimers(() => {
		const b = box();
		handlePlayerCommand({ cmd: 'play' }, b.depsFor(b.state));
		handleTelemetry({ entryId: 'jo', positionSec: 30.6, playing: true }, b.depsFor(b.state));
		b.state.flushNow();

		// Core is down for 8 s; the TV plays on, to 38.6 s, and redials once core is back.
		b.later(8_000);
		const after = b.reboot();
		expect(after.playback).toMatchObject({ currentEntryId: 'jo', isPlaying: true, positionSec: 30 });
		expect(b.heard(after)).toBeCloseTo(38.6, 2);
	}));

test('a restart while paused, or after a seek, keeps the saved position as true at boot', () =>
	withFakeTimers(() => {
		const b = box();
		const deps = b.depsFor(b.state);
		handlePlayerCommand({ cmd: 'play' }, deps);
		handleTelemetry({ entryId: 'jo', positionSec: 30.6, playing: true }, deps);
		handlePlayerCommand({ cmd: 'pause' }, deps);
		b.state.flushNow();
		b.later(8_000);
		const paused = b.reboot();
		expect(paused.positionAt).toBeNull();
		expect(b.heard(paused)).toBe(30);

		handlePlayerCommand({ cmd: 'play' }, deps);
		handlePlayerCommand({ cmd: 'seek', positionSec: 50, entryId: 'jo' }, deps);
		b.state.flushNow();
		b.later(8_000);
		const sought = b.reboot();
		expect(sought.positionAt, 'the seek is true when it landed, unknown after boot').toBeNull();
		expect(b.heard(sought)).toBe(50);
	}));
