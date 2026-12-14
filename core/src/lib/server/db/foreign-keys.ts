// #5429: the columns that point at a table, read from the database's own foreign keys, so a list kept by hand can't
// miss one. An account merge moves every column pointing at `people`.
import { sql } from 'drizzle-orm';
import type { DB } from './index';

type Runs = Pick<DB, 'all' | 'run'>;

/** Every `table.column` with a foreign key to `parent`, in schema order. */
export function columnsPointingAt(db: Pick<DB, 'all'>, parent: string): { table: string; column: string }[] {
	return db.all<{ table: string; column: string }>(
		sql`SELECT m.name AS "table", f."from" AS "column" FROM sqlite_master m, pragma_foreign_key_list(m.name) f
			WHERE m.type = 'table' AND f."table" = ${parent} ORDER BY m.name, f.id`
	);
}

/** Re-key every column pointing at `parent` from `fromId` to `intoId`, inside the caller's transaction. Where the
 *  column is part of a primary or unique key and `intoId` already holds a row under the same key, theirs stays and
 *  `fromId`'s goes: one cheer per person, one login, one "Don't keep my nights". */
export function moveRefs(tx: Runs, parent: string, fromId: string, intoId: string): void {
	for (const { table, column } of columnsPointingAt(tx, parent)) {
		const t = sql.identifier(table);
		const c = sql.identifier(column);
		tx.run(sql`UPDATE OR IGNORE ${t} SET ${c} = ${intoId} WHERE ${c} = ${fromId}`);
		tx.run(sql`DELETE FROM ${t} WHERE ${c} = ${fromId}`);
	}
}
