// The Romanization switch (proposal 46, migration 0026): a room saved before it upgrades to ON, and OFF survives a
// round trip through SQLite rather than only through memory.
import { test, expect } from 'bun:test';
import { join } from 'node:path';
import { openDb } from '$lib/server/db/index';
import { runMigrations } from '$lib/server/db/migrate';
import { SettingsRepository } from '$lib/server/state/settings-repository';

const DRIZZLE = join(import.meta.dir, '..', '..', '..', '..', 'drizzle');

test('an existing room reads Romanization on, and a room that turns it off reads off again', () => {
	const { db, sqlite } = openDb(':memory:');
	runMigrations(db, DRIZZLE);
	sqlite.exec("INSERT INTO rooms (id, code, created_at) VALUES ('old', 'OLD', 0)");
	sqlite.exec("INSERT INTO room_settings (room_id) VALUES ('old')");

	const settings = new SettingsRepository(db);
	expect(settings.getRoom('old').lyricsRomanization).toBe(true);
	expect(settings.setRoom({ lyricsRomanization: false }, 'old').lyricsRomanization).toBe(false);
	expect(new SettingsRepository(db).getRoom('old').lyricsRomanization).toBe(false);
	// Another field's save keeps the choice: setRoom writes the whole row.
	expect(settings.setRoom({ lyricsScalePct: 110 }, 'old').lyricsRomanization).toBe(false);
});
