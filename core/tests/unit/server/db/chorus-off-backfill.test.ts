// A new room starts with the chorus off, and a host can turn it on (#1513). The backfill for rooms saved before
// that went with the pre-reset migrations (docs/SERVER.md#schema-and-migrations).
import { test, expect } from 'bun:test';
import { openDb } from '$lib/server/db/index';
import { runMigrations } from '$lib/server/db/migrate';
import { SettingsRepository } from '$lib/server/state/settings-repository';

test('a new room reads the chorus off, and a host can still turn it on', () => {
	const { db } = openDb(':memory:');
	runMigrations(db);
	const rooms = new SettingsRepository(db);
	expect(rooms.getRoom('new').tvChorus).toBe(false);
	rooms.setRoom({ tvChorus: true }, 'new');
	expect(new SettingsRepository(db).getRoom('new').tvChorus).toBe(true);
});
