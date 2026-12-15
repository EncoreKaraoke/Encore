// #5429: every row a room or a night owns names it with a foreign key, so removing the room or the night takes the
// row with it; and the room's next night is a nights row from its first snapshot on, not a column on rooms.
import { test, expect } from 'bun:test';
import { count, sql } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import {
	crateItems,
	crates,
	nightDiscards,
	nights,
	performances,
	playbackState,
	queueEntries,
	rooms,
	roomSettings,
	searchLog
} from '$lib/server/db/schema';
import { NightLog } from '$lib/server/nights/repository';

const OWNED: [string, string, string][] = [
	['queue_entries', 'room_id', 'rooms'],
	['playback_state', 'room_id', 'rooms'],
	['room_settings', 'room_id', 'rooms'],
	['performances', 'room_id', 'rooms'],
	['performances', 'night_id', 'nights'],
	['night_discards', 'room_id', 'rooms'],
	['night_discards', 'night_id', 'nights'],
	['crates', 'room_id', 'rooms'],
	['crate_items', 'crate_id', 'crates'],
	['search_log', 'room_id', 'rooms']
];

test('each column naming its room, night or crate has a cascading key', () => {
	const db = migratedDb();
	for (const [table, column, parent] of OWNED) {
		const keys = db.all<{ table: string; from: string; on_delete: string }>(
			sql`SELECT "table", "from", on_delete FROM pragma_foreign_key_list(${table})`
		);
		expect(keys.filter((k) => k.from === column)).toEqual([{ table: parent, from: column, on_delete: 'CASCADE' }]);
	}
	expect(db.all(sql`SELECT name FROM pragma_table_info('rooms') WHERE name = 'next_night_id'`)).toEqual([]);
});

test("a room's delete takes every row it owns, and a night's its turns and pending drops", () => {
	const db = seedRows(migratedDb(), { media: ['m'], participants: ['s'], nights: ['n'], room: 'r' });
	const turn = { roomId: 'r', nightId: 'n', singerId: 's', mediaId: 'm', startedAt: 1, endedAt: 2 };
	const crate = { id: 'c', roomId: 'r', name: 'c', position: 0, createdAt: 1, updatedAt: 1 };
	db.insert(performances)
		.values({ ...turn, id: 'p', entryId: 'e', end: 'finished' })
		.run();
	db.insert(nightDiscards).values({ roomId: 'r', nightId: 'n', singerId: 's', why: 'history' }).run();
	db.insert(queueEntries)
		.values({ id: 'q', mediaId: 'm', singerId: 's', rotationSeq: 0, addedAt: 1, roomId: 'r' })
		.run();
	db.insert(playbackState).values({ roomId: 'r' }).run();
	db.insert(roomSettings).values({ roomId: 'r' }).run();
	db.insert(crates).values(crate).run();
	db.insert(crateItems).values({ id: 'ci', crateId: 'c', mediaId: 'm', position: 0 }).run();
	db.insert(searchLog).values({ id: 'sl', roomId: 'r', q: 'x', at: 1 }).run();
	const n = (table: SQLiteTable) => db.select({ n: count() }).from(table).get()!.n;

	db.delete(nights).run();
	expect([n(performances), n(nightDiscards)]).toEqual([0, 0]);
	db.delete(crates).run();
	expect(n(crateItems)).toBe(0);

	db.insert(crates).values(crate).run();
	db.delete(rooms).run();
	for (const table of [queueEntries, playbackState, roomSettings, crates, searchLog]) expect(n(table)).toBe(0);
});

test('a night not yet begun is a nights row with no end: never current, never history, until a turn begins it', () => {
	const db = seedRows(migratedDb(), { rooms: ['r'] });
	const log = new NightLog(db);
	const named = log.nightOf('r', 1_000);
	expect(db.select({ id: nights.id, endedAt: nights.endedAt }).from(nights).all()).toEqual([
		{ id: named, endedAt: null }
	]);
	expect(log.currentNight('r', 2_000)).toBeNull();
	expect(log.lastClosed('r', 0)).toBeNull();
	// End the night before any song begins it under the same id (D-39's cold /ended finds it).
	log.close('r', 3_000);
	expect(log.lastClosed('r', 0)).toMatchObject({ id: named, startedAt: 3_000, closedAt: 3_000 });
	expect(new NightLog(db).nightOf('r', 4_000)).not.toBe(named);
});
