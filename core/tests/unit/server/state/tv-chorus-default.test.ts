// The chorus treatment is OFF by default (#1513): a room that never saved its settings reads it off, a first save
// that leaves the switch alone writes it off, and a room that turned it on keeps it on.
import { test, expect } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { DEFAULT_ROOM_SETTINGS } from '$lib/contract';

test('the chorus is off by default, and a room keeps the value it saved', () => {
	expect(DEFAULT_ROOM_SETTINGS.tvChorus).toBe(false);
	const settings = new SettingsRepository(migratedDb());

	expect(settings.getRoom('fresh').tvChorus).toBe(false);

	settings.setRoom({ lyricsLeadMs: 0 }, 'saved-other');
	expect(settings.getRoom('saved-other').tvChorus).toBe(false);

	settings.setRoom({ tvChorus: true }, 'turned-on');
	settings.setRoom({ lyricsLeadMs: 0 }, 'turned-on');
	expect(settings.getRoom('turned-on').tvChorus).toBe(true);
});
