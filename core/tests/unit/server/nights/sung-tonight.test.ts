// #2326 (D-20): `Person.sungTonight` counts the singer's songs finished tonight. Failed and skipped turns are not
// songs sung, and someone who doesn't keep their nights is not counted, as on "Tonight".
import { expect, test } from 'bun:test';
import { migratedDb as emptyDb, seedRows } from '$lib/server/db/test-db';
import { NightLog, type Turn } from '$lib/server/nights/repository';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import type { PlaybackState } from '$lib/contract';
import { factsFor, nothingSung, WARMUP } from '../realtime/room-facts';

const T0 = 1_700_000_000_000;
const migratedDb = () => seedRows(emptyDb(), { participants: ['theo', 'maya'], room: 'room-1' });
const turn = (entryId: string, end: Turn['end'], singerId = 'theo'): Turn => ({
	roomId: 'room-1',
	singerId,
	personId: null,
	mediaId: 'm1',
	entryId,
	startedAt: T0,
	endedAt: T0 + 180_000,
	end,
	keyShift: 0,
	guideLevel: null
});
const noone = () => null;

test('D-20: sungTonight counts finished turns only, and follows a Try again that later finished', () => {
	const log = new NightLog(migratedDb());
	expect(log.finishedBy('theo', noone)).toBe(0);
	log.record(turn('e1', 'finished'), log.take('e1'));
	log.record(turn('e2', 'skipped'), log.take('e2'));
	log.record(turn('e3', 'failed'), log.take('e3'));
	log.record(turn('e4', 'finished', 'maya'), log.take('e4'));
	expect(log.finishedBy('theo', noone)).toBe(1);
	log.record(turn('e3', 'finished'), log.take('e3'));
	expect(log.finishedBy('theo', noone)).toBe(2);
	expect(log.finishedBy('maya', noone)).toBe(1);
});

test("D-20: someone who doesn't keep their nights reads 0, and counts again once they do", () => {
	const log = new NightLog(migratedDb());
	log.record(turn('e1', 'finished'), log.take('e1'));
	expect(log.finishedBy('theo', noone)).toBe(1);
	log.setRecording(['theo'], false, T0);
	expect(log.finishedBy('theo', noone)).toBe(0);
	log.setRecording(['theo'], true, T0);
	expect(log.finishedBy('theo', noone)).toBe(1);
});

test("D-20, D-18: the snapshot carries each person's sungTonight and the room's cap", () => {
	const idle: PlaybackState = {
		currentEntryId: null,
		positionSec: 0,
		isPlaying: false,
		keyShift: 0,
		background: null,
		guideLevel: null
	};
	const sync: Sync = {
		type: 'queue:sync',
		rev: 1,
		entries: [],
		singers: [{ id: 's1', displayName: 'Ana', slot: 1, joinedAt: T0 }],
		media: [],
		online: ['s1'],
		away: []
	};
	const room = buildRoomSnapshot(
		sync,
		idle,
		factsFor({
			roomId: 'r1',
			code: 'ABC123',
			viewer: undefined,
			tvStatus: 'none',
			now: T0,
			cheers: EMPTY_CHEERS,
			sungTonight: () => 3,
			cap: 12,
			started: true,
			canKey: true,
			phase: WARMUP,
			recap: nothingSung(1)
		})
	);
	expect(room.people[0]!.sungTonight).toBe(3);
	expect(room.room.cap).toBe(12);
});
