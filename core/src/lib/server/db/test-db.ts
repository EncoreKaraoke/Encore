// Canonical in-memory test database: the SINGLE source, opening the same way production does
// (openDb's pragmas) and running the same migration entry point (runMigrations/findMigrationsDir), so
// a migration or pragma change can't silently skip a test path that re-implemented its own DB setup.
import { and, eq, ne } from 'drizzle-orm';
import { openDb } from './index';
import { runMigrations } from './migrate';
import { media, nights, participants, people, rooms } from './schema';
import type { DB } from './index';

/** A fresh, fully-migrated in-memory Drizzle handle with the same pragmas production opens with. */
export function migratedDb(): DB {
	const { db } = openDb(':memory:');
	runMigrations(db);
	return db;
}

/** The bare rows a fixture's other rows point at, as the foreign keys need (#5429). Participants and nights (ended,
 *  at 0) go in `room`, made here unless it is already a row. */
export function seedRows(
	db: DB,
	rows: {
		rooms?: readonly string[];
		people?: readonly string[];
		participants?: readonly string[];
		nights?: readonly string[];
		room?: string;
		media?: readonly string[];
	}
): DB {
	for (const id of rows.media ?? [])
		db.insert(media)
			.values({ id, source: 'youtube', sourceRef: `seed-${id}`, title: id, durationSec: 0 })
			.onConflictDoNothing()
			.run();
	for (const id of rows.rooms ?? []) db.insert(rooms).values({ id, code: id, createdAt: 0 }).run();
	for (const id of rows.people ?? []) db.insert(people).values({ id, displayName: id, slot: 1, createdAt: 0 }).run();
	if (!rows.participants?.length && !rows.nights?.length) return db;
	const roomId = rows.room ?? 'seed-room';
	db.insert(rooms).values({ id: roomId, code: roomId, createdAt: 0 }).onConflictDoNothing().run();
	for (const id of rows.nights ?? [])
		db.insert(nights).values({ id, roomId, startedAt: 0, endedAt: 0 }).onConflictDoNothing().run();
	for (const id of rows.participants ?? [])
		db.insert(participants)
			.values({ id, displayName: id, slot: 1, sessionToken: `seed-${id}`, joinedAt: 0, roomId })
			.onConflictDoNothing()
			.run();
	return db;
}

/** The room's party not started again, its open night going on (the close needs none: its next night starts so). */
export function unstartParty(db: DB, roomId: string): void {
	db.update(nights)
		.set({ partyStartedAt: null })
		.where(and(eq(nights.roomId, roomId), ne(nights.status, 'closed')))
		.run();
}

/** A turn's `cheerers`, each a guest participant seeded in `room` (a cheer row names a participant). */
export function seedCheerers(db: DB, ids: readonly string[], at: number, room?: string) {
	seedRows(db, { participants: ids, room });
	return new Map(ids.map((id) => [id, { by: { singerId: id }, at }]));
}
