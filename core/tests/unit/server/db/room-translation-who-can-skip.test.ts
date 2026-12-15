// Translation and "Who can skip" (proposal 49 and #1571): a new room reads Translation off and everyone can skip,
// and both survive a round trip through SQLite.
import { test, expect } from 'bun:test';
import { openDb } from '$lib/server/db/index';
import { runMigrations } from '$lib/server/db/migrate';
import { seedRows } from '$lib/server/db/test-db';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { DEFAULT_ROOM_SETTINGS, normalizeRoomSettings } from '$lib/contract';

test('both settings survive SQLite, and another field’s save keeps them', () => {
	const { db } = openDb(':memory:');
	runMigrations(db);
	seedRows(db, { rooms: ['new'] });
	const settings = new SettingsRepository(db);
	expect(settings.getRoom('new')).toMatchObject({ lyricsTranslation: false, whoCanSkip: 'everyone' });

	settings.setRoom({ lyricsTranslation: true, whoCanSkip: 'singer' }, 'new');
	expect(new SettingsRepository(db).getRoom('new')).toMatchObject({ lyricsTranslation: true, whoCanSkip: 'singer' });
	// setRoom writes the whole row.
	expect(settings.setRoom({ lyricsScalePct: 110 }, 'new')).toMatchObject({
		lyricsTranslation: true,
		whoCanSkip: 'singer'
	});
});

test('a value outside the two choices keeps the room on the one it has', () => {
	const base = { ...DEFAULT_ROOM_SETTINGS, whoCanSkip: 'singer' as const, lyricsTranslation: true };
	const junk = { whoCanSkip: 'host', lyricsTranslation: 'yes' } as never;
	expect(normalizeRoomSettings(junk, base)).toMatchObject({ whoCanSkip: 'singer', lyricsTranslation: true });
	expect(normalizeRoomSettings({})).toMatchObject({ whoCanSkip: 'everyone', lyricsTranslation: false });
});
