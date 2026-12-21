// #2423 (D-20, AR-23): `RoomView.nightId` names the night, not the room. A box keeps one room for good, so the
// phone's offline queue scopes its ops by this: one id from the night's first snapshot on, a new one every night.
import { expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';
import { migratedDb as emptyDb, seedRows } from '$lib/server/db/test-db';
import { nights, performances, rooms } from '$lib/server/db/schema';
import { NIGHT_GAP_MS, NightLog, type Turn } from '$lib/server/nights/repository';
import { diffSnapshots } from '$lib/server/realtime/room-diff';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import type { PlaybackState } from '$lib/contract';
import { factsFor, nothingSung, WARMUP } from '../realtime/room-facts';

const T0 = 1_700_000_000_000;
const migratedDb = () => seedRows(emptyDb(), { rooms: ['room-1', 'room-2'], participants: ['theo'] });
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

const rows = (db: ReturnType<typeof emptyDb>) =>
	db.select({ id: nights.id, endedAt: nights.endedAt }).from(nights).orderBy(nights.id).all();

test('asking for the night before its first turn writes its row not yet begun, which the first turn begins', () => {
	const db = migratedDb();
	const log = new NightLog(db);
	const named = log.nightOf('room-1', T0);
	log.nightOf('room-1', T0 + 60_000);
	// One row, with no end: no history, no cold /ended, until a turn or End the night begins it (#5429).
	expect(rows(db)).toEqual([{ id: named, endedAt: null }]);
	expect(log.startedAtOf(named)).toBeNull();
	log.record(turn('e1', T0 + 60_000), log.take('e1'));
	expect(rows(db)).toEqual([{ id: named, endedAt: T0 + 240_000 }]);
	expect(log.startedAtOf(named)).toBe(T0 + 60_000);
});

test('a restart before the first turn keeps the id phones were sent; the night that takes it begins it (#4051)', () => {
	const db = emptyDb();
	db.insert(rooms).values({ id: 'room-1', code: 'PINE42', createdAt: T0 }).run();
	seedRows(db, { participants: ['theo'], room: 'room-1' });
	const named = new NightLog(db).nightOf('room-1', T0);
	// A replayed offline op carries this id, and the room refuses any other (#4027).
	const restarted = new NightLog(db);
	expect(restarted.nightOf('room-1', T0 + 60_000)).toBe(named);
	restarted.record(turn('e1', T0 + 60_000), restarted.take('e1'));
	expect(rows(db)).toEqual([{ id: named, endedAt: T0 + 240_000 }]);
	expect(new NightLog(db).currentNight('room-1', T0 + 300_000)).toBe(named);

	// End the night before any song: its row takes the named id, and the next night gets a new one after a restart.
	const later = T0 + 600_000 + NIGHT_GAP_MS;
	const next = restarted.nightOf('room-1', later);
	expect(new NightLog(db).nightOf('room-1', later)).toBe(next);
	restarted.close('room-1', later + 1);
	expect(rows(db)).toEqual([
		{ id: named, endedAt: T0 + 240_000 },
		{ id: next, endedAt: later + 1 }
	]);
	expect(new NightLog(db).nightOf('room-1', later + 2)).not.toBe(next);
});

test('a next night named while the last one had lapsed goes when End the night closes that one instead', () => {
	const db = migratedDb();
	const log = new NightLog(db);
	log.record(turn('e1', T0), log.take('e1'));
	// Past the gap a snapshot names the next night; then a long song begun before the gap ends, keeping the night on.
	const lapsed = T0 + 180_000 + NIGHT_GAP_MS;
	const named = log.nightOf('room-1', lapsed);
	log.record({ ...turn('e2', lapsed - 60_000), endedAt: lapsed + 60_000 }, log.take('e2'));
	const first = log.currentNight('room-1', lapsed + 120_000)!;
	log.close('room-1', lapsed + 120_000);
	expect(rows(db)).toEqual([{ id: first, endedAt: lapsed + 120_000 }]);
	expect(new NightLog(db).nightOf('room-1', lapsed + 180_000)).not.toBe(named);
});

test('a next night named inside a command that throws still takes its turns, and its End the night', () => {
	const throwing = (db: ReturnType<typeof migratedDb>, log: NightLog) =>
		expect(() =>
			db.transaction(() => {
				log.nightOf('room-1', T0);
				throw new Error('command failed');
			})
		).toThrow('command failed');
	// The row rolls back with the command; memory keeps the id phones were sent.
	const db = migratedDb();
	const log = new NightLog(db);
	throwing(db, log);
	expect(rows(db)).toEqual([]);
	const named = log.nightOf('room-1', T0);
	log.record(turn('e1', T0), log.take('e1'));
	expect(rows(db)).toEqual([{ id: named, endedAt: T0 + 180_000 }]);
	expect(db.select({ night: performances.nightId }).from(performances).all()).toEqual([{ night: named }]);

	const db2 = migratedDb();
	const log2 = new NightLog(db2);
	throwing(db2, log2);
	const named2 = log2.nightOf('room-1', T0);
	log2.close('room-1', T0 + 60_000);
	expect(log2.lastClosed('room-1', 0)).toMatchObject({ id: named2, closedAt: T0 + 60_000 });
});

test("End the night that fails to write the night's row keeps the named id (#4061)", () => {
	const db = emptyDb();
	db.insert(rooms).values({ id: 'room-1', code: 'PINE42', createdAt: T0 }).run();
	seedRows(db, { participants: ['theo'], room: 'room-1' });
	const log = new NightLog(db);
	const named = log.nightOf('room-1', T0);
	// A trigger refusing the write makes the songless night's update fail.
	db.run(sql`CREATE TRIGGER refuse BEFORE UPDATE ON nights BEGIN SELECT RAISE(ABORT, 'refused'); END`);
	expect(() => log.close('room-1', T0 + 60_000)).toThrow();
	expect(rows(db)).toEqual([{ id: named, endedAt: null }]);
	// The same instance still names it and holds no close, so phones' replays still match.
	expect(log.nightOf('room-1', T0 + 120_000)).toBe(named);
	expect(log.closedAt('room-1')).toBeNull();
});

const idle: PlaybackState = {
	currentEntryId: null,
	positionSec: 0,
	isPlaying: false,
	keyShift: 0,
	background: null,
	guideLevel: null
};
const sync: Sync = { type: 'queue:sync', rev: 1, entries: [], singers: [], media: [], online: [], away: [] };
const snapshotOn = (nightId: string) =>
	buildRoomSnapshot(
		sync,
		idle,
		factsFor({
			roomId: 'room-1',
			nightId,
			code: 'PINE42',
			viewer: undefined,
			tvStatus: 'none',
			now: T0,
			cheers: EMPTY_CHEERS,
			started: true,
			canKey: true,
			cap: 20,
			phase: WARMUP,
			recap: nothingSung(0)
		})
	);

test('the snapshot carries it as room.nightId, beside the room id that never changes', () => {
	expect(snapshotOn('n-1').room).toMatchObject({ id: 'room-1', nightId: 'n-1' });
});

test('a new night reaches a socket already open as a room.patch with the new nightId, and nothing else', () => {
	expect(diffSnapshots(snapshotOn('n-1'), snapshotOn('n-2'))).toEqual([
		{ type: 'room.patch', patch: { nightId: 'n-2' } }
	]);
	expect(diffSnapshots(snapshotOn('n-1'), snapshotOn('n-1'))).toEqual([]);
});
