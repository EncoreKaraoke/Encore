// Song colours and "Save music videos" (proposal 31): a new room starts on Black with Glow ready under Song colours,
// and saving music videos starts off.
import { test, expect } from 'bun:test';
import { openDb } from '$lib/server/db/index';
import { runMigrations } from '$lib/server/db/migrate';
import { SettingsRepository } from '$lib/server/state/settings-repository';

test('a new room starts on Black with Glow ready under Song colours', () => {
	const { db } = openDb(':memory:');
	runMigrations(db);
	expect(new SettingsRepository(db).getRoom('new')).toMatchObject({ tvBackgroundStyle: 'off', tvVisualizer: 'glow' });
});

test('saving music videos starts off', () => {
	const { db, sqlite } = openDb(':memory:');
	runMigrations(db);
	const cols = sqlite.query('PRAGMA table_info(global_settings)').all() as { name: string; dflt_value: string }[];
	expect(cols.find((c) => c.name === 'save_music_videos')?.dflt_value).toBe('false');
});
