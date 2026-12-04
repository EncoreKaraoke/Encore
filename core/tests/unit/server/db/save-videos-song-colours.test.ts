// The TV look a new room starts on (D-44) and "Save music videos" (proposal 31), which starts off.
import { test, expect } from 'bun:test';
import { openDb } from '$lib/server/db/index';
import { runMigrations } from '$lib/server/db/migrate';
import { SettingsRepository } from '$lib/server/state/settings-repository';

test("a new room starts on the beat, dimmed at late night, with today's lyrics look", () => {
	const { db } = openDb(':memory:');
	runMigrations(db);
	expect(new SettingsRepository(db).getRoom('new')).toMatchObject({
		tvBehind: 'beat',
		tvDimLate: true,
		lyricsFont: 'system',
		lyricsLinesBefore: 2,
		lyricsLinesAfter: 2
	});
});

test('saving music videos starts off', () => {
	const { db, sqlite } = openDb(':memory:');
	runMigrations(db);
	const cols = sqlite.query('PRAGMA table_info(global_settings)').all() as { name: string; dflt_value: string }[];
	expect(cols.find((c) => c.name === 'save_music_videos')?.dflt_value).toBe('false');
});
