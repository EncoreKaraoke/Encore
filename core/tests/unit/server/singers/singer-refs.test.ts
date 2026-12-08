// #3953: every schema column that can hold a singer id is listed, so the guest prune never deletes a named guest.
import { test, expect } from 'bun:test';
import { getTableColumns, getTableName, is } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import * as schema from '$lib/server/db/schema';
import { SINGER_REFS, SINGER_REFS_BY_NAME } from '$lib/server/singers/singer-refs';

const namesASinger = (column: string) => /singer_id$|_by$|^subject_id$|^person_key$|^owner_id$/.test(column);

test('every schema column that can name a singer is in SINGER_REFS or handled by name, once', () => {
	const found = Object.values(schema)
		.filter((t: unknown): t is SQLiteTable => is(t, SQLiteTable))
		.flatMap((t) => Object.values(getTableColumns(t)).map((c) => `${getTableName(t)}.${c.name}`))
		.filter((name) => namesASinger(name.split('.')[1]!));
	const listed: string[] = [...SINGER_REFS.map((c) => `${getTableName(c.table)}.${c.name}`), ...SINGER_REFS_BY_NAME];
	expect(new Set(listed).size).toBe(listed.length);
	expect(found.filter((c) => !listed.includes(c))).toEqual([]);
	expect(listed.filter((c) => !found.includes(c))).toEqual([]);
});
