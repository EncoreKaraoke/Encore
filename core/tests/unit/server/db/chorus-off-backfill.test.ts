// Done-when: every room saved before `0025_chorus_off` reads the chorus OFF after the upgrade, and nothing else it
// saved changes (#1513).
//
// STAGED IN TWO RUNS, as in lyrics-lead-backfill.test.ts: the shipped migrations up to 0025, then rows as a room
// that saved its settings held them, then the real folder. A single `runMigrations` creates the table with the new
// default and proves nothing about the rooms that already exist.
import { test, expect } from 'bun:test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '$lib/server/db/index';
import { runMigrations } from '$lib/server/db/migrate';
import { SettingsRepository } from '$lib/server/state/settings-repository';

const DRIZZLE = join(import.meta.dir, '..', '..', '..', '..', 'drizzle');
const TAG = '0025_chorus_off';

/** The shipped migrations folder as it stood before 0025: every entry ahead of it, none after (a later one applied
 *  first would make the migrator skip 0025). */
function before0025(): string {
	const dir = mkdtempSync(join(tmpdir(), 'encore-drizzle-'));
	mkdirSync(join(dir, 'meta'), { recursive: true });
	const journal = JSON.parse(readFileSync(join(DRIZZLE, 'meta', '_journal.json'), 'utf8')) as {
		entries: { tag: string }[];
	};
	expect(
		journal.entries.some((e) => e.tag === TAG),
		`${TAG} must be in the journal`
	).toBe(true);
	journal.entries = journal.entries.slice(
		0,
		journal.entries.findIndex((e) => e.tag === TAG)
	);
	for (const e of journal.entries) copyFileSync(join(DRIZZLE, `${e.tag}.sql`), join(dir, `${e.tag}.sql`));
	writeFileSync(join(dir, 'meta', '_journal.json'), JSON.stringify(journal));
	return dir;
}

test('0025 turns the chorus off in every saved room and keeps the rest of each room', () => {
	const staged = before0025();
	try {
		const { db, sqlite } = openDb(':memory:');
		runMigrations(db, staged);
		// Rows as they stood before 0025, written as raw SQL: today's repository already defaults the chorus off.
		// One room on the old column default, one where a host turned it on and moved other settings too.
		sqlite.exec("INSERT INTO room_settings (room_id, lyrics_lead_ms) VALUES ('old-default', 0)");
		sqlite.exec(
			"INSERT INTO room_settings (room_id, tv_chorus, tv_reactions, lyrics_lead_ms) VALUES ('turned-on', 1, 0, 120)"
		);
		const old = new SettingsRepository(db);
		expect(old.getRoom('old-default').tvChorus).toBe(true);
		expect(old.getRoom('turned-on').tvChorus).toBe(true);

		runMigrations(db, DRIZZLE);

		const after = new SettingsRepository(db);
		expect(after.getRoom('old-default').tvChorus).toBe(false);
		expect(after.getRoom('turned-on').tvChorus).toBe(false);
		expect(after.getRoom('turned-on').tvReactions, 'the rebuild keeps every other column').toBe(false);
		expect(after.getRoom('turned-on').lyricsLeadMs).toBe(120);
		// And a host can still turn it back on.
		after.setRoom({ tvChorus: true }, 'turned-on');
		expect(after.getRoom('turned-on').tvChorus).toBe(true);
	} finally {
		rmSync(staged, { recursive: true, force: true });
	}
});
