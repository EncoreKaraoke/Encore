// #4245, #4346: the room's settings rows and its `rooms` row were read from SQLite dozens of times per join, line op
// and song second. Each is kept after its first read until a write could change it. Writes are seen on the SQLite
// handle itself, under drizzle and raw SQL alike: one that names a table forgets that table's rows, and one it cannot
// name (raw SQL past the pattern, `exec`, a transaction's start or end) forgets every row. No row is kept inside a
// transaction, so a rolled-back write is never served. A write from another process (the sqlite3 CLI) is not seen.
import type { Database, Statement } from 'bun:sqlite';

// On the handle, not in this module: a SvelteKit route's bundle has its own copy of this file (#4336).
const KEPT = Symbol.for('encore.rowCache');
type Watched = Database & { [KEPT]?: Map<string, unknown> };

const READ = /^\s*(?:select\b|pragma\s+\w+\s*(?:;|$)|explain\b)/i;
const WRITE =
	/^\s*(?:insert(?:\s+or\s+\w+)?\s+into|replace\s+into|update(?:\s+or\s+\w+)?|delete\s+from)\s+[`"[]?(\w+)/i;
const RUNS = new Set<PropertyKey>(['run', 'all', 'get', 'values', 'iterate']);
// A delete here reaches other tables through their foreign keys (`ON DELETE SET NULL` blanks a `rooms` column),
// which no statement names, so it forgets every row. Nothing changes these tables' ids, so no update reaches further.
const CASCADES = new Set(['participants', 'people']);
const DELETES = /^\s*(?:delete\s+from|replace\s+into|insert\s+or\s+replace)\b/i;

/** Forgets the rows of `table` (keys `table` and `table:<id>`), or every row when `table` is null. */
function forget(kept: Map<string, unknown>, table: string | null): void {
	if (table === null) return kept.clear();
	for (const key of kept.keys()) if (key === table || key.startsWith(`${table}:`)) kept.delete(key);
}

/** A statement that forgets what it may write, before it runs and after. A read runs as it is. */
function watched(kept: Map<string, unknown>, sql: string, stmt: Statement): Statement {
	if (READ.test(sql)) return stmt;
	const named = WRITE.exec(sql)?.[1]?.toLowerCase() ?? null;
	const table = named && CASCADES.has(named) && DELETES.test(sql) ? null : named;
	return new Proxy(stmt, {
		get(target, key) {
			const value = Reflect.get(target, key, target);
			if (typeof value !== 'function') return value;
			if (!RUNS.has(key)) return value.bind(target);
			return (...args: unknown[]) => {
				forget(kept, table);
				try {
					return value.apply(target, args);
				} finally {
					forget(kept, table);
				}
			};
		}
	});
}

/** Watches every write on `sqlite` once; the handle's kept rows. */
export function watchWrites(sqlite: Database): Map<string, unknown> {
	const s = sqlite as Watched;
	const have = s[KEPT];
	if (have) return have;
	const kept = new Map<string, unknown>();
	s[KEPT] = kept;
	const prepare = s.prepare.bind(s);
	const query = s.query.bind(s);
	const exec = s.exec.bind(s);
	const run = s.run.bind(s);
	const transaction = s.transaction.bind(s);
	s.prepare = ((sql: string, ...rest: unknown[]) =>
		watched(kept, sql, prepare(sql, ...(rest as [])))) as typeof s.prepare;
	s.query = ((sql: string) => watched(kept, sql, query(sql))) as typeof s.query;
	s.exec = ((...args: Parameters<typeof exec>) => {
		forget(kept, null);
		try {
			return exec(...args);
		} finally {
			forget(kept, null);
		}
	}) as typeof s.exec;
	s.run = ((...args: Parameters<typeof run>) => {
		forget(kept, null);
		try {
			return run(...args);
		} finally {
			forget(kept, null);
		}
	}) as typeof s.run;
	// The wrapper runs inside BEGIN and before COMMIT or ROLLBACK; nothing is kept in between (`readOnce`).
	s.transaction = ((fn: (...a: unknown[]) => unknown) =>
		transaction(function (this: unknown, ...a: unknown[]) {
			forget(kept, null);
			try {
				return fn.apply(this, a);
			} finally {
				forget(kept, null);
			}
		})) as typeof s.transaction;
	return kept;
}

/** `read()`, or the row an earlier `read` of `key` on this handle returned, if no write has touched its table since.
 *  `key` is the table's name, or `<table>:<id>`. A kept row is frozen: it is every later reader's too. */
export function readOnce<T>(db: { $client: Database }, key: string, read: () => T): T {
	const kept = watchWrites(db.$client);
	if (kept.has(key)) return kept.get(key) as T;
	const row = read();
	if (!db.$client.inTransaction) kept.set(key, row && typeof row === 'object' ? Object.freeze(row) : row);
	return row;
}
