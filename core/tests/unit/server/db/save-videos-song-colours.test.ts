// Migration 0030 (proposal 31): the audio visualizer becomes Song colours, in the room default and a song's override;
// a room that kept its visualizer keeps its shape, any other gets Glow; and "Save music videos" arrives off.
//
// STAGED IN TWO RUNS, as in room-translation-who-can-skip.test.ts: the shipped migrations before 0030, rows as they
// stood then, then the real folder.
import { test, expect } from 'bun:test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '$lib/server/db/index';
import { runMigrations } from '$lib/server/db/migrate';
import { SettingsRepository } from '$lib/server/state/settings-repository';

const DRIZZLE = join(import.meta.dir, '..', '..', '..', '..', 'drizzle');
const TAG = '0030_save_videos_song_colours';

type Journal = { entries: { tag: string; when: number }[] };
const journal = (): Journal => JSON.parse(readFileSync(join(DRIZZLE, 'meta', '_journal.json'), 'utf8')) as Journal;

function before0030(): string {
	const dir = mkdtempSync(join(tmpdir(), 'encore-drizzle-'));
	mkdirSync(join(dir, 'meta'), { recursive: true });
	const j = journal();
	j.entries = j.entries.slice(
		0,
		j.entries.findIndex((e) => e.tag === TAG)
	);
	for (const e of j.entries) copyFileSync(join(DRIZZLE, `${e.tag}.sql`), join(dir, `${e.tag}.sql`));
	writeFileSync(join(dir, 'meta', '_journal.json'), JSON.stringify(j));
	return dir;
}

test('0030 is in the journal, stamped after the one before it, so the migrator applies it', () => {
	const entries = journal().entries;
	const at = entries.findIndex((e) => e.tag === TAG);
	expect(at, `${TAG} must be in the journal`).toBeGreaterThan(0);
	expect(entries[at]!.when).toBeGreaterThan(entries[at - 1]!.when);
});

test('a visualizer room becomes Song colours with its shape; the others get Glow and keep their style', () => {
	const staged = before0030();
	try {
		const { db, sqlite } = openDb(':memory:');
		runMigrations(db, staged);
		sqlite.exec(`INSERT INTO room_settings (room_id, tv_background_style, tv_visualizer) VALUES
			('viz', 'visualizer', 'starfield'), ('solid', 'solid', 'moire'), ('plain', 'off', 'plasma')`);
		sqlite.exec(`INSERT INTO playback_state (room_id, background) VALUES ('viz', 'visualizer'), ('solid', 'singer')`);

		runMigrations(db, DRIZZLE);

		const rooms = new SettingsRepository(db);
		expect(rooms.getRoom('viz')).toMatchObject({ tvBackgroundStyle: 'song', tvVisualizer: 'starfield' });
		expect(rooms.getRoom('solid')).toMatchObject({ tvBackgroundStyle: 'solid', tvVisualizer: 'glow' });
		expect(rooms.getRoom('plain')).toMatchObject({ tvBackgroundStyle: 'off', tvVisualizer: 'glow' });
		const overrides = sqlite.query('SELECT room_id, background FROM playback_state ORDER BY room_id').all();
		expect(overrides).toEqual([
			{ room_id: 'solid', background: 'singer' },
			{ room_id: 'viz', background: 'song' }
		]);
		const saved = sqlite.query('SELECT save_music_videos AS v FROM global_settings').all() as { v: number }[];
		expect(saved.every((r) => r.v === 0)).toBe(true);
	} finally {
		rmSync(staged, { recursive: true, force: true });
	}
});

test('a new room starts on Black with Glow ready under Song colours', () => {
	const { db } = openDb(':memory:');
	runMigrations(db, DRIZZLE);
	expect(new SettingsRepository(db).getRoom('new')).toMatchObject({ tvBackgroundStyle: 'off', tvVisualizer: 'glow' });
});
