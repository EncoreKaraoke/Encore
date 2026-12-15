// A new room reads the measured 40 ms display lead, and a save keeps it. The backfill that moved old rooms off 0
// went with the pre-reset migrations (docs/SERVER.md#schema-and-migrations); every database now starts at the baseline.
import { test, expect } from 'bun:test';
import { openDb } from '$lib/server/db/index';
import { runMigrations } from '$lib/server/db/migrate';
import { seedRows } from '$lib/server/db/test-db';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { DEFAULT_LYRICS_LEAD_MS } from '$lib/contract';

test('a new room resolves to the measured display lead, and a save keeps it', () => {
	const { db } = openDb(':memory:');
	runMigrations(db);
	seedRows(db, { rooms: ['fresh'] });
	const settings = new SettingsRepository(db);

	expect(settings.getRoom('fresh').lyricsLeadMs).toBe(DEFAULT_LYRICS_LEAD_MS);
	expect(settings.setRoom({ lyricsScalePct: 110 }, 'fresh').lyricsLeadMs).toBe(DEFAULT_LYRICS_LEAD_MS);
});
