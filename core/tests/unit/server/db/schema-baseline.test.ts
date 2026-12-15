// ENC-FND-015 (03 §3, DL-OWN-02): one schema baseline, `bun run db:reset`, and the fixture database on that baseline.
import { afterEach, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { at, repoRoot } from '$test';
import { fixtureDb } from '$lib/server/db/fixture-db';
import { DEFAULT_MODEL_PROFILE } from '$lib/contract';

const DRIZZLE = at('drizzle');
const BASELINE = readFileSync(join(DRIZZLE, '0000_baseline.sql'), 'utf8');

interface SnapshotColumn {
	type: string;
	notNull: boolean;
	default?: string | number | boolean;
}
const SNAPSHOT = JSON.parse(readFileSync(join(DRIZZLE, 'meta', '0000_snapshot.json'), 'utf8')) as {
	tables: Record<string, { columns: Record<string, SnapshotColumn> }>;
};

/** 03 §3, row by row: what each D-item puts in the baseline (`table.column` -> `type, NOT NULL?, default`) and what it
 *  deletes (a table or a `table.column`). Each API item adds its row in the PR that changes the schema. */
const SPEC: { d: string; columns?: Record<string, string>; deleted?: string[] }[] = [
	{
		d: 'D-03',
		columns: {
			'admin_sessions.token_hash': 'text, not null, -',
			'admin_sessions.created_at': 'integer, not null, -',
			'admin_sessions.expires_at': 'integer, not null, -'
		},
		deleted: ['host_sessions']
	},
	{ d: 'D-18', columns: { 'global_settings.max_phones': 'integer, not null, 20' } },
	{
		d: 'D-29',
		columns: {
			'lyrics_reports.id': 'text, not null, -',
			'lyrics_reports.media_id': 'text, not null, -',
			'lyrics_reports.by_singer_id': 'text, null, -',
			'lyrics_reports.by_person_id': 'text, null, -',
			'lyrics_reports.kind': 'text, not null, -',
			'lyrics_reports.note': 'text, null, -',
			'lyrics_reports.created_at': 'integer, not null, -',
			'lyrics_reports.closed_at': 'integer, null, -',
			'lyrics_reports.closed_by': 'text, null, -',
			'lyrics_reports.closed_reason': 'text, null, -'
		}
	},
	{
		d: 'D-15',
		columns: {
			'workers.id': 'text, not null, -',
			'workers.name': 'text, not null, -',
			'workers.first_seen': 'integer, not null, -',
			'workers.last_seen': 'integer, not null, -',
			'workers.last_hello': 'text, not null, -',
			'workers.settings': "text, not null, '{}'"
		}
	},
	{
		d: 'D-27',
		columns: { 'participants.slot': 'integer, not null, -', 'people.slot': 'integer, not null, -' },
		deleted: ['participants.color', 'people.color']
	},
	{
		d: 'D-19',
		columns: {
			'rooms.code_expires_at': 'integer, null, -',
			'rooms.previous_code': 'text, null, -',
			'rooms.previous_code_until': 'integer, null, -'
		}
	},
	{
		d: 'D-02',
		columns: {
			'rooms.host_singer_id': 'text, null, -',
			'rooms.host_since': 'integer, null, -',
			'room_locks.room_id': 'text, not null, -',
			'room_locks.control': 'text, not null, -',
			'host_invites.id': 'text, not null, -',
			'host_invites.room_id': 'text, not null, -',
			'host_invites.from_singer_id': 'text, null, -',
			'host_invites.asked_by': 'text, not null, -',
			'host_invites.to_singer_id': 'text, not null, -',
			'host_invites.created_at': 'integer, not null, -',
			'host_invites.expires_at': 'integer, not null, -',
			'host_invites.status': "text, not null, 'pending'"
		},
		// #5429: a room_locks row per lock replaced the JSON list.
		deleted: ['rooms.host_locks']
	},
	{
		d: 'D-40',
		columns: {
			'rooms.host_lock_all': 'integer, not null, false',
			'host_asks.room_id': 'text, not null, -',
			'host_asks.singer_id': 'text, not null, -',
			'host_asks.control': 'text, not null, -',
			'host_asks.at': 'integer, not null, -'
		}
	},
	{
		d: 'D-09',
		columns: {
			'crates.id': 'text, not null, -',
			'crates.room_id': 'text, not null, -',
			'crates.name': 'text, not null, -',
			'crates.phase': 'text, null, -',
			'crates.hidden': 'integer, not null, false',
			'crates.position': 'integer, not null, -',
			'crates.created_by': 'text, null, -',
			'crates.created_at': 'integer, not null, -',
			'crates.updated_at': 'integer, not null, -',
			'crates.deleted_at': 'integer, null, -',
			'crate_items.id': 'text, not null, -',
			'crate_items.crate_id': 'text, not null, -',
			'crate_items.media_id': 'text, not null, -',
			'crate_items.position': 'integer, not null, -',
			'rooms.featured_crate_id': 'text, null, -',
			'rooms.featured_by': 'text, null, -',
			'rooms.featured_at': 'integer, null, -'
		}
	},
	{
		// ENC-API-081: the model profile replaces the global model columns and the room quality ceiling (DL-BLD-32).
		d: 'D-15 B2, D-31',
		columns: { 'model_profile.id': "text, not null, 'default'", 'model_profile.profile': 'text, not null, -' },
		deleted: [
			'global_settings.default_engine',
			'global_settings.default_model',
			'global_settings.enqueue_upgrade',
			'global_settings.upgrade_engine',
			'global_settings.upgrade_model',
			'global_settings.default_fetcher',
			'global_settings.asr_model',
			'global_settings.sync_mode',
			'room_settings.max_quality_rank'
		]
	},
	{
		d: 'D-13',
		columns: {
			'nights.party_started_at': 'integer, null, -',
			'room_check_state.room_id': 'text, not null, -',
			'room_check_state.check_id': 'text, not null, -',
			'room_check_state.hidden_by': 'text, null, -',
			'room_check_state.hidden_at': 'integer, null, -',
			'room_check_state.asked_by': 'text, null, -',
			'room_check_state.asked_at': 'integer, null, -'
		}
	},
	// ENC-API-066: End the night's 1-minute Undo window.
	{ d: 'D-23', columns: { 'nights.ending_at': 'integer, null, -' } },
	{
		d: 'D-39',
		columns: {
			'nights.end_after_turn_id': 'text, null, -',
			'nights.end_after_by_singer_id': 'text, null, -',
			'nights.end_after_at': 'integer, null, -',
			'nights.ended_by_singer_id': 'text, null, -',
			'nights.ended_by_person_id': 'text, null, -'
		}
	},
	// ENC-API-082: the English bundle an align attempt was sent, then ran.
	{ d: 'D-15 B5', columns: { 'job_attempts.aligner': 'text, null, -' } },
	{
		d: 'D-11',
		columns: { 'queue_entries.retries': 'integer, not null, 0' },
		deleted: ['queue_entries.play_failed', 'queue_entries.play_failures']
	},
	// ENC-API-085: how the admin pinned a remake (03 §3 names no column for B9; these keep the pin across a restart).
	{
		d: 'D-15 B9',
		columns: {
			'jobs.pin_worker_id': 'text, null, -',
			'jobs.pin_engine': 'text, null, -',
			'jobs.pin_model': 'text, null, -'
		}
	},
	{
		d: 'D-07',
		columns: {
			'queue_entries.partner_singer_id': 'text, null, -',
			'queue_entries.duet_state': 'text, null, -',
			'queue_entries.duet_to': 'text, null, -',
			'queue_entries.duet_expires_at': 'integer, null, -',
			'performances.partner_singer_id': 'text, null, -',
			'performances.partner_person_id': 'text, null, -'
		}
	},
	{
		d: 'D-36',
		columns: {
			'search_log.id': 'text, not null, -',
			'search_log.room_id': 'text, not null, -',
			'search_log.singer_id': 'text, null, -',
			'search_log.person_id': 'text, null, -',
			'search_log.q': 'text, not null, -',
			'search_log.at': 'integer, not null, -'
		}
	},
	// ENC-API-135: a night's cheer unit and its place. `nights_place_idx` is nights_room_idx (asserted below).
	{ d: 'D-35', columns: { 'nights.cheers_unit': "text, not null, 'people'", 'nights.place': 'text, null, -' } },
	// #2481: Delete history's and Keep off's pending drop of tonight's rows, kept across a restart.
	{
		d: 'D-35 #2481',
		columns: {
			'night_discards.room_id': 'text, not null, -',
			'night_discards.night_id': 'text, not null, -',
			'night_discards.singer_id': 'text, not null, -',
			'night_discards.person_id': 'text, null, -',
			'night_discards.why': 'text, not null, -',
			'night_discards.sang_before': 'integer, not null, false',
			'night_discards.settled_at': 'integer, null, -'
		}
	},
	// #2486: End the night's close, kept across a restart.
	{ d: 'D-23 #2486', columns: { 'nights.closed_at': 'integer, null, -' } },
	// #5429: the room's next night is its row from the first snapshot on, not yet begun until `ended_at` is set.
	{ d: 'D-20 #5429', columns: { 'nights.ended_at': 'integer, null, -' }, deleted: ['rooms.next_night_id'] },
	// #5429: the night going on is the room's open `nights` row, so `rooms` keeps none of it.
	{
		d: 'D-22 D-23 D-39 #5429',
		columns: {
			'nights.status': "text, not null, 'closed'",
			'nights.phase': "text, not null, 'warmup'",
			'nights.ended_paused': 'integer, not null, false',
			'nights.end_after_staged_at': 'integer, null, -'
		},
		deleted: [
			'rooms.phase',
			'rooms.phase_mode',
			'rooms.last_call',
			'rooms.phase_since',
			'rooms.phase_held',
			'rooms.started_at',
			'rooms.ended_at',
			'rooms.ended_by_singer_id',
			'rooms.ended_by_person_id',
			'rooms.ended_paused',
			'rooms.end_after_turn_id',
			'rooms.end_after_by_singer_id',
			'rooms.end_after_at',
			'rooms.end_after_staged_at'
		]
	},
	// D-46: Forget's 10 s window, and the Needs-you items marked seen.
	{
		d: 'D-46',
		columns: {
			'workers.forgotten_at': 'integer, null, -',
			'needs_you_seen.item_id': 'text, not null, -',
			'needs_you_seen.seen_at': 'integer, not null, -',
			'needs_you_seen.seen_by': 'text, null, -'
		}
	},
	// D-46: an account merge waiting out its Undo window.
	{
		d: 'D-46 accounts',
		columns: {
			'account_merges.id': 'text, not null, -',
			'account_merges.person_id': 'text, not null, -',
			'account_merges.into_person_id': 'text, not null, -',
			'account_merges.payload': 'text, not null, -',
			'account_merges.created_at': 'integer, not null, -',
			'account_merges.applies_at': 'integer, not null, -',
			'account_merges.status': "text, not null, 'pending'"
		}
	}
];

const dirs: string[] = [];
afterEach(() => {
	for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function tempDir(): string {
	const d = mkdtempSync(join(tmpdir(), 'encore-db-reset-'));
	dirs.push(d);
	return d;
}

function dbReset(dataDir: string, extra: { args?: readonly string[]; env?: Readonly<Record<string, string>> } = {}) {
	return spawnSync(process.execPath, [at('scripts/db-reset.ts'), ...(extra.args ?? [])], {
		cwd: repoRoot,
		encoding: 'utf8',
		env: { ...process.env, NODE_ENV: 'development', DATA_DIR: dataDir, ...extra.env }
	});
}
const sha = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

/** Every column of a database as `table.column` -> `type, notnull, default`, the shape the spec rows use. */
function columnsOf(sqlite: Database): Map<string, string> {
	const out = new Map<string, string>();
	const tables = sqlite
		.query(
			"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '__drizzle_migrations'"
		)
		.all() as { name: string }[];
	for (const { name } of tables)
		for (const c of sqlite.query(`PRAGMA table_info("${name}")`).all() as {
			name: string;
			type: string;
			notnull: number;
			dflt_value: string | null;
		}[])
			out.set(
				`${name}.${c.name}`,
				`${c.type.toLowerCase()}, ${c.notnull ? 'not null' : 'null'}, ${c.dflt_value ?? '-'}`
			);
	return out;
}

test('core/drizzle is one baseline, regenerated from schema.ts', () => {
	expect(readdirSync(DRIZZLE).filter((f) => f.endsWith('.sql'))).toEqual(['0000_baseline.sql']);
	expect(readMigrationFiles({ migrationsFolder: DRIZZLE })).toHaveLength(1);
	const out = tempDir();
	const gen = spawnSync(
		process.execPath,
		[
			at('node_modules/drizzle-kit/bin.cjs'),
			'generate',
			'--dialect',
			'sqlite',
			'--schema',
			'./src/lib/server/db/schema.ts',
			'--out',
			out,
			'--name',
			'baseline'
		],
		{ cwd: repoRoot, encoding: 'utf8' }
	);
	expect(gen.status, gen.stderr).toBe(0);
	expect(readFileSync(join(out, '0000_baseline.sql'), 'utf8'), 'schema.ts changed: run `bun run db:generate`').toBe(
		BASELINE
	);
});

test('db:reset builds a working dev database from no database', () => {
	const dir = tempDir();
	const run = dbReset(dir);
	expect(run.status, run.stderr).toBe(0);
	const sqlite = new Database(join(dir, 'encore.sqlite'));
	const hashes = sqlite.query('SELECT hash FROM __drizzle_migrations').all() as { hash: string }[];
	expect(hashes.map((h) => h.hash)).toEqual(readMigrationFiles({ migrationsFolder: DRIZZLE }).map((m) => m.hash));
	sqlite.exec("INSERT INTO rooms (id, code, created_at) VALUES ('r1', 'ABCD', 1)");
	sqlite.close();
});

test('db:reset seeds model_profile with the ModelProfile defaults, not with any old setting (D-15 B2, DL-BLD-37)', () => {
	const dir = tempDir();
	const run = dbReset(dir);
	expect(run.status, run.stderr).toBe(0);
	const sqlite = new Database(join(dir, 'encore.sqlite'));
	const rows = sqlite.query('SELECT id, profile FROM model_profile').all() as { id: string; profile: string }[];
	sqlite.close();
	expect(rows.map((r) => r.id)).toEqual(['default']);
	expect(JSON.parse(rows[0]!.profile)).toEqual(DEFAULT_MODEL_PROFILE);
});

test('db:reset remakes an existing dev database, old schema or current, and keeps nothing', () => {
	const dir = tempDir();
	const path = join(dir, 'encore.sqlite');
	const old = new Database(path, { create: true });
	old.exec('CREATE TABLE rooms (id text PRIMARY KEY, code text NOT NULL)');
	old.exec("INSERT INTO rooms VALUES ('r1', 'ABCD')");
	old.close();
	writeFileSync(`${path}-shm`, 'stale');
	for (let i = 0; i < 2; i++) {
		const run = dbReset(dir);
		expect(run.status, run.stderr).toBe(0);
		const sqlite = new Database(path);
		expect(sqlite.query('SELECT count(*) AS n FROM rooms').get()).toEqual({ n: 0 });
		sqlite.exec("INSERT INTO rooms (id, code, created_at) VALUES ('r2', 'EFGH', 1)");
		sqlite.close();
	}
});

test("db:reset deletes the op ledger's sidecar and its WAL and SHM too: its ops belong to the old database", () => {
	const dir = tempDir();
	const sidecar = join(dir, 'op-ledger.sqlite');
	for (const f of [sidecar, `${sidecar}-wal`, `${sidecar}-shm`]) writeFileSync(f, 'stale');
	const run = dbReset(dir);
	expect(run.status, run.stderr).toBe(0);
	for (const f of [sidecar, `${sidecar}-wal`, `${sidecar}-shm`]) expect(existsSync(f), f).toBe(false);
});

for (const [why, extra] of [
	['NODE_ENV=production', { env: { NODE_ENV: 'production' } }],
	['inside the Encore image', { env: { ENCORE_IMAGE: 'core' } }],
	['a target that is not the dev database', { args: ['elsewhere/encore.sqlite'] }]
] as const) {
	test(`db:reset refuses ${why}, exits non-zero and touches nothing`, () => {
		const dir = tempDir();
		const path = join(dir, 'encore.sqlite');
		const sqlite = new Database(path, { create: true });
		sqlite.exec("CREATE TABLE keep (v text); INSERT INTO keep VALUES ('mine')");
		sqlite.close();
		const before = sha(path);
		const run = dbReset(dir, extra);
		expect(run.status).not.toBe(0);
		expect(run.stderr).toContain('db:reset refused');
		expect(sha(path)).toBe(before);
		expect(existsSync(join(repoRoot, 'elsewhere'))).toBe(false);
	});
}

test('a db:reset database has exactly the tables and columns of the baseline, with type and default', () => {
	const dir = tempDir();
	expect(dbReset(dir).status).toBe(0);
	const sqlite = new Database(join(dir, 'encore.sqlite'), { readonly: true });
	const actual = columnsOf(sqlite);
	sqlite.close();
	const expected = new Map<string, string>();
	for (const [table, { columns }] of Object.entries(SNAPSHOT.tables))
		for (const [name, c] of Object.entries(columns))
			expected.set(`${table}.${name}`, `${c.type}, ${c.notNull ? 'not null' : 'null'}, ${c.default ?? '-'}`);
	expect(expected.size).toBeGreaterThan(100);
	expect(Object.fromEntries(actual)).toEqual(Object.fromEntries(expected));

	const tables = new Set([...actual.keys()].map((k) => k.split('.')[0]));
	for (const row of SPEC) {
		for (const [column, shape] of Object.entries(row.columns ?? {}))
			expect(actual.get(column), `${row.d} ${column}`).toBe(shape);
		for (const gone of row.deleted ?? [])
			expect(gone.includes('.') ? actual.has(gone) : tables.has(gone), `${row.d} deletes ${gone}`).toBe(false);
	}
});

test("D-35's nights_place_idx (room_id, ended_at) is one index on those columns; D-39 adds nights_ended_idx", () => {
	const dir = tempDir();
	expect(dbReset(dir).status).toBe(0);
	const sqlite = new Database(join(dir, 'encore.sqlite'), { readonly: true });
	const indexes = sqlite.query("SELECT name FROM pragma_index_list('nights') WHERE origin = 'c'").all() as {
		name: string;
	}[];
	const cols = indexes.map(({ name }) => [
		name,
		(sqlite.query(`SELECT name FROM pragma_index_info('${name}')`).all() as { name: string }[]).map((c) => c.name)
	]);
	sqlite.close();
	// 03 D-35: "drop it if nights_room_idx already covers it", so one index, never two on the same columns.
	// #5429's nights_open_idx is on `room_id` alone (a room's one night not closed), so it is not one of those.
	expect(cols.sort()).toEqual([
		['nights_ended_idx', ['ended_at']],
		['nights_open_idx', ['room_id']],
		['nights_room_idx', ['room_id', 'ended_at']]
	]);
});

test("D-46's account_merges_person_idx is on (person_id, status)", () => {
	const dir = tempDir();
	expect(dbReset(dir).status).toBe(0);
	const sqlite = new Database(join(dir, 'encore.sqlite'), { readonly: true });
	const cols = sqlite.query("SELECT name FROM pragma_index_info('account_merges_person_idx')").all();
	sqlite.close();
	expect(cols).toEqual([{ name: 'person_id' }, { name: 'status' }]);
});

test('the fixture database loads from the same baseline, and a fixture missing a column fails at load', () => {
	const flag = process.env.ENCORE_FIXTURES;
	try {
		delete process.env.ENCORE_FIXTURES;
		expect(() => fixtureDb()).toThrow('ENCORE_FIXTURES=1');
		process.env.ENCORE_FIXTURES = '1';
		const db = fixtureDb({ rooms: [{ id: 'r1', code: 'ABCD', created_at: 1 }] });
		const hashes = db.$client.query('SELECT hash FROM __drizzle_migrations').all() as { hash: string }[];
		expect(hashes.map((h) => h.hash)).toEqual(readMigrationFiles({ migrationsFolder: DRIZZLE }).map((m) => m.hash));
		expect(db.$client.query('SELECT code FROM rooms').all()).toEqual([{ code: 'ABCD' }]);
		// A fixture written for another schema: a column the baseline lacks, or a required one left out.
		expect(() => fixtureDb({ rooms: [{ id: 'r1', code: 'ABCD', created_at: 1, colour: 'red' }] })).toThrow(/colour/);
		expect(() => fixtureDb({ rooms: [{ id: 'r1', created_at: 1 }] })).toThrow(/NOT NULL.*code/);
	} finally {
		if (flag === undefined) delete process.env.ENCORE_FIXTURES;
		else process.env.ENCORE_FIXTURES = flag;
	}
});
