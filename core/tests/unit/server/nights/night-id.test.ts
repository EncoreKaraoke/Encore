// #2423 (D-20, AR-23): `RoomView.nightId` names the night, not the room. A box keeps one room for good, so the
// phone's offline queue scopes its ops by this: one id from the night's first snapshot on, a new one every night.
import { expect, test } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { NIGHT_GAP_MS, NightLog, type Turn } from '$lib/server/nights/repository';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import type { PlaybackState } from '$lib/contract';

const T0 = 1_700_000_000_000;
const turn = (entryId: string, startedAt: number): Turn => ({
	roomId: 'room-1',
	singerId: 'theo',
	personId: null,
	mediaId: 'm1',
	entryId,
	startedAt,
	endedAt: startedAt + 180_000,
	end: 'finished',
	keyShift: 0,
	guideLevel: null
});

test('a night keeps the id its first snapshot named, through its turns; the next night gets a new one', () => {
	const log = new NightLog(migratedDb());
	// Before the night's first turn ends there is no `nights` row yet, and the id is already fixed.
	const first = log.nightOf('room-1', T0);
	expect(log.nightOf('room-1', T0 + 60_000)).toBe(first);
	log.record(turn('e1', T0 + 60_000), log.take('e1'));
	expect(log.currentNight('room-1', T0 + 300_000)).toBe(first);
	log.record(turn('e2', T0 + 600_000), log.take('e2'));
	expect(log.nightOf('room-1', T0 + 900_000)).toBe(first);

	// Past the gap with no turn, the room is on a new night, with a new id, which its first turn then takes.
	const later = T0 + 600_000 + 180_000 + NIGHT_GAP_MS + 1;
	const second = log.nightOf('room-1', later);
	expect(second).not.toBe(first);
	log.record(turn('e3', later + 60_000), log.take('e3'));
	expect(log.currentNight('room-1', later + 300_000)).toBe(second);
	// Another room's nights are its own.
	expect(log.nightOf('room-2', later)).not.toBe(second);
});

test('the snapshot carries it as room.nightId, beside the room id that never changes', () => {
	const idle: PlaybackState = {
		currentEntryId: null,
		positionSec: 0,
		isPlaying: false,
		keyShift: 0,
		background: null,
		guideLevel: null
	};
	const sync: Sync = { type: 'queue:sync', rev: 1, entries: [], singers: [], media: [], online: [], away: [] };
	const snap = buildRoomSnapshot(sync, idle, {
		roomId: 'room-1',
		nightId: 'n-1',
		code: 'PINE42',
		viewer: undefined,
		tvStatus: 'none',
		now: T0,
		cheers: EMPTY_CHEERS
	});
	expect(snap.room).toMatchObject({ id: 'room-1', nightId: 'n-1' });
});
