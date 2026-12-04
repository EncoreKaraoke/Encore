// D-44 (ENC-API-144, 03 §3): the baseline's TV look columns, with the four background ones gone.
import { test, expect } from 'bun:test';
import { openDb } from '$lib/server/db/index';
import { runMigrations } from '$lib/server/db/migrate';

test('room_settings has the five new columns NOT NULL with their defaults, and the four background ones are gone', () => {
	const { db, sqlite } = openDb(':memory:');
	runMigrations(db);
	const cols = sqlite.query('PRAGMA table_info(room_settings)').all() as {
		name: string;
		notnull: number;
		dflt_value: string | null;
	}[];
	const col = (name: string) => cols.find((c) => c.name === name);
	const want: Record<string, string> = {
		tv_behind: "'beat'",
		tv_dim_late: 'true',
		tv_next_mode: "'end'",
		tv_qr_mode: "'between'",
		tv_code_shown: 'true',
		// shortcut: today's 'system' and 2/2 until ENC-TVC-090 flips them to D-44's 'sign' and 1/1.
		lyrics_font: "'system'",
		tv_progress_style: "'edge'",
		lyrics_lines_before: '2',
		lyrics_lines_after: '2'
	};
	for (const [name, dflt] of Object.entries(want)) {
		expect(col(name)?.notnull, name).toBe(1);
		expect(col(name)?.dflt_value, name).toBe(dflt);
	}
	for (const gone of ['tv_background_style', 'tv_background_color', 'tv_background_dim', 'tv_visualizer'])
		expect(col(gone), gone).toBeUndefined();
});
