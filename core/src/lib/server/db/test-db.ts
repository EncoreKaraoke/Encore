// Canonical in-memory test database: the SINGLE source, opening the same way production does
// (openDb's pragmas) and running the same migration entry point (runMigrations/findMigrationsDir), so
// a migration or pragma change can't silently skip a test path that re-implemented its own DB setup.
import { openDb } from './index';
import { runMigrations } from './migrate';
import { people, rooms } from './schema';
import type { DB } from './index';

/** A fresh, fully-migrated in-memory Drizzle handle with the same pragmas production opens with. */
export function migratedDb(): DB {
	const { db } = openDb(':memory:');
	runMigrations(db);
	return db;
}

/** The bare `rooms` and `people` rows a fixture's participants point at, as the foreign keys need (#5429). */
export function seedRows(db: DB, rows: { rooms?: readonly string[]; people?: readonly string[] }): DB {
	for (const id of rows.rooms ?? []) db.insert(rooms).values({ id, code: id, createdAt: 0 }).run();
	for (const id of rows.people ?? []) db.insert(people).values({ id, displayName: id, slot: 1, createdAt: 0 }).run();
	return db;
}
