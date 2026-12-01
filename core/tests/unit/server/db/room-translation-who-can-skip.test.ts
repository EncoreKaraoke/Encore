// Migration 0027 (proposal 49 and #1571): a room saved before it reads Translation off and "Who can skip" as
// everyone, keeps every other choice, and both new settings survive a round trip through SQLite.
//
// STAGED IN TWO RUNS, as in chorus-off-backfill.test.ts: the shipped migrations up to 0027, a room row as it stood
// then, then the real folder. A single `runMigrations` creates the table with the new columns and proves nothing
// about the rooms that already exist.
import { test, expect } from 'bun:test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '$lib/server/db/index';
import { runMigrations } from '$lib/server/db/migrate';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { DEFAULT_ROOM_SETTINGS, normalizeRoomSettings } from '$lib/contract';

const DRIZZLE = join(import.meta.dir, '..', '..', '..', '..', 'drizzle');
const TAG = '0027_room_translation_who_can_skip';

type Journal = { entries: { tag: string; when: number }[] };
const journal = (): Journal => JSON.parse(readFileSync(join(DRIZZLE, 'meta', '_journal.json'), 'utf8')) as Journal;

/** The shipped folder as it stood before 0027: every entry ahead of it, none after. */
function before0027(): string {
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

test('0027 is the latest migration and is stamped after the one before it, so the migrator applies it', () => {
	const entries = journal().entries;
	const at = entries.findIndex((e) => e.tag === TAG);
	expect(at, `${TAG} must be in the journal`).toBe(entries.length - 1);
	expect(entries[at]!.when).toBeGreaterThan(entries[at - 1]!.when);
});

test('a room saved before 0027 reads Translation off and everyone can skip, and keeps the rest', () => {
	const staged = before0027();
	try {
		const { db, sqlite } = openDb(':memory:');
		runMigrations(db, staged);
		// Raw SQL: today's repository already reads the new columns, which this table doesn't have yet.
		sqlite.exec(
			"INSERT INTO room_settings (room_id, lyrics_romanization, tv_reactions, lyrics_lead_ms) VALUES ('old', 0, 0, 120)"
		);

		runMigrations(db, DRIZZLE);

		const room = new SettingsRepository(db).getRoom('old');
		expect(room.lyricsTranslation).toBe(false);
		expect(room.whoCanSkip).toBe('everyone');
		expect(room.lyricsRomanization, 'the other columns are untouched').toBe(false);
		expect(room.tvReactions).toBe(false);
		expect(room.lyricsLeadMs).toBe(120);
	} finally {
		rmSync(staged, { recursive: true, force: true });
	}
});

test('both settings survive SQLite, and another field’s save keeps them', () => {
	const { db } = openDb(':memory:');
	runMigrations(db, DRIZZLE);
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
