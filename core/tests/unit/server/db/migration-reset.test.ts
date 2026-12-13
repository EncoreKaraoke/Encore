// The migration reset (docs/SERVER.md#schema-and-migrations): one `0000_baseline` builds every table, booting again changes nothing, and a database
// made under the old migration history is refused before anything is written, and never deleted.
import { test, expect } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';
import { openDb } from '$lib/server/db/index';
import { PreResetDatabaseError, preResetMessage, runMigrations } from '$lib/server/db/migrate';
import { IN_CONTAINER } from '$lib/server/in-container';
import * as schema from '$lib/server/db/schema';

const DRIZZLE = join(import.meta.dir, '..', '..', '..', '..', 'drizzle');
const sha = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

function tempDir(): string {
	return mkdtempSync(join(tmpdir(), 'encore-reset-'));
}

test('the migrations start from the one baseline', () => {
	expect(
		readdirSync(DRIZZLE)
			.filter((f) => f.endsWith('.sql'))
			.sort()[0]
	).toBe('0000_baseline.sql');
	const sql = readFileSync(join(DRIZZLE, '0000_baseline.sql'), 'utf8');
	// A foreign key's `ON UPDATE` / `ON DELETE` clause is part of a CREATE, not a statement of its own (#5429).
	expect(sql.replace(/\bON (UPDATE|DELETE)\b/g, '')).not.toMatch(/\b(ALTER|INSERT|UPDATE|DELETE)\b/);
});

test('a fresh database gets the baseline, and every table in the schema', () => {
	const { db, sqlite } = openDb(':memory:');
	runMigrations(db);
	const applied = sqlite.query('SELECT hash FROM __drizzle_migrations').all() as { hash: string }[];
	expect(applied.map((r) => r.hash)).toEqual(readMigrationFiles({ migrationsFolder: DRIZZLE }).map((m) => m.hash));
	const tables = new Set(
		(sqlite.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name)
	);
	const expected = Object.values(schema)
		.filter((v) => typeof v === 'object' && v !== null && Symbol.for('drizzle:IsDrizzleTable') in v)
		.map((t) => getTableConfig(t as never).name);
	expect(expected.length).toBeGreaterThan(10);
	for (const name of expected) expect(tables.has(name), name).toBe(true);
});

test('booting twice changes nothing and keeps the data', () => {
	const dir = tempDir();
	try {
		const path = join(dir, 'encore.sqlite');
		const first = openDb(path);
		runMigrations(first.db);
		first.sqlite.exec("INSERT INTO rooms (id, code, created_at) VALUES ('r1', 'ABCD', 1)");
		const rowsBefore = first.sqlite.query('SELECT * FROM __drizzle_migrations').all();
		first.sqlite.close();

		const second = openDb(path);
		runMigrations(second.db);
		expect(second.sqlite.query('SELECT * FROM __drizzle_migrations').all()).toEqual(rowsBefore);
		expect(second.sqlite.query('SELECT id, code FROM rooms').all()).toEqual([{ id: 'r1', code: 'ABCD' }]);
		second.sqlite.close();
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('#5423: the baseline alone makes the indexes merge, Delete me, the same-song move and the job lookups read', () => {
	const { db, sqlite } = openDb(':memory:');
	migrate(db, { migrationsFolder: DRIZZLE });
	const names = (sqlite.query("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[]).map(
		(r) => r.name
	);
	for (const name of [
		'jobs_media_type_updated_idx',
		'jobs_singer_idx',
		'crate_items_media_idx',
		'performance_cheers_person_idx',
		'search_log_person_at_idx'
	])
		expect(names, name).toContain(name);
	sqlite.close();
});

test('a database from before the reset is refused with the way out, and left exactly as it was', () => {
	const dir = tempDir();
	try {
		const path = join(dir, 'encore.sqlite');
		// What an old install holds: drizzle's own table with a pre-reset migration, and its data.
		const old = openDb(path);
		old.sqlite.exec(
			'CREATE TABLE __drizzle_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, hash text NOT NULL, created_at numeric)'
		);
		old.sqlite.exec("INSERT INTO __drizzle_migrations (hash, created_at) VALUES ('pre-reset-baseline', 1700000000000)");
		old.sqlite.exec('CREATE TABLE rooms (id text PRIMARY KEY, code text NOT NULL)');
		old.sqlite.exec("INSERT INTO rooms VALUES ('r1', 'ABCD')");
		old.sqlite.close();
		const before = sha(path);

		const boot = openDb(path);
		let error: unknown;
		try {
			runMigrations(boot.db);
		} catch (e) {
			error = e;
		}
		expect(error).toBeInstanceOf(PreResetDatabaseError);
		// The folder it names depends on where the suite runs: the host folder inside a container (CI), else this one.
		expect((error as Error).message).toBe(preResetMessage(join(realpathSync(dir), 'encore.sqlite'), IN_CONTAINER));
		const tables = boot.sqlite.query("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
		boot.sqlite.close();

		// Nothing written, nothing deleted.
		expect(tables).toEqual([{ name: '__drizzle_migrations' }, { name: 'rooms' }, { name: 'sqlite_sequence' }]);
		expect(existsSync(path)).toBe(true);
		expect(sha(path)).toBe(before);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

// Tables but no migration record: an empty `__drizzle_migrations`, or none at all. Not fresh, so refused the same way.
for (const [shape, setup] of [
	[
		'an empty migrations table',
		'CREATE TABLE __drizzle_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, hash text NOT NULL, created_at numeric)'
	],
	['no migrations table', '']
] as const) {
	test(`a database with tables and ${shape} is refused, and left exactly as it was`, () => {
		const dir = tempDir();
		try {
			const path = join(dir, 'encore.sqlite');
			const old = openDb(path);
			if (setup) old.sqlite.exec(setup);
			old.sqlite.exec('CREATE TABLE rooms (id text PRIMARY KEY, code text NOT NULL)');
			old.sqlite.exec("INSERT INTO rooms VALUES ('r1', 'ABCD')");
			old.sqlite.close();
			const before = sha(path);

			const boot = openDb(path);
			expect(() => runMigrations(boot.db)).toThrow(PreResetDatabaseError);
			boot.sqlite.close();
			expect(sha(path)).toBe(before);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
}

test('an empty migrations table with no other table is still a fresh database', () => {
	const { db, sqlite } = openDb(':memory:');
	sqlite.exec(
		'CREATE TABLE __drizzle_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, hash text NOT NULL, created_at numeric)'
	);
	runMigrations(db);
	expect((sqlite.query('SELECT count(*) AS n FROM __drizzle_migrations').get() as { n: number }).n).toBeGreaterThan(0);
});

test('in a container the message names the host folder, not the container path', () => {
	const inDocker = preResetMessage('/app/data/encore.sqlite', true);
	expect(inDocker).not.toContain('/app/data');
	expect(inDocker).toContain(
		'the data path ./dev.sh compose prints (.encore/data in your Encore checkout, or $ENCORE_DATA_VOLUME if you set it)'
	);
	expect(preResetMessage('/srv/encore/data/encore.sqlite', false)).toContain('(/srv/encore/data)');
	expect(inDocker).toContain('run `bun run db:reset` in core/');
});
