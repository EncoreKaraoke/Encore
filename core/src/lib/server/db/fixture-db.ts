// The fixture database (ENCORE_FIXTURES=1, 03 D-32): in memory, built by the same baseline as every other database.
import { openDb, type DB } from './index';
import { runMigrations } from './migrate';

export type FixtureRows = Record<string, Record<string, unknown>[]>;

/** Rows insert by column name in one transaction, so a fixture naming a column the baseline lacks, or leaving out a
 *  required one, throws here at load. */
export function fixtureDb(rows: FixtureRows = {}): DB {
	if (process.env.ENCORE_FIXTURES !== '1') throw new Error('the fixture database needs ENCORE_FIXTURES=1');
	const { db, sqlite } = openDb(':memory:');
	runMigrations(db);
	sqlite.transaction(() => {
		for (const [table, list] of Object.entries(rows))
			for (const row of list) {
				const cols = Object.keys(row);
				sqlite
					.query(
						`INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`
					)
					.run(...(Object.values(row) as never[]));
			}
	})();
	return db;
}
