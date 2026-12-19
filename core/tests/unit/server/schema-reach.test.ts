// #5852 PR 12: only a repository (`repository.ts` or `*-repository.ts`) and the db/ folder import the schema or
// drizzle, so a table's queries have one home. db-reach.test.ts holds the other half: nobody reads `app.db`.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const CORE = join(import.meta.dir, '../../..');
const SCHEMA =
	/from\s+['"](?:[^'"]*\/db\/schema(?:\.[cm]?[jt]s)?|drizzle-orm(?:\/[^'"]*)?)['"]|import\(\s*['"](?:[^'"]*\/db\/schema|drizzle-orm)/;
const REPOSITORY = /(^|\/|-)repository\.ts$/;

test('only repositories and db/ import the schema or drizzle', () => {
	const files = readdirSync(join(CORE, 'src'), { recursive: true, withFileTypes: true })
		.filter((e) => e.isFile() && /\.(ts|svelte)$/.test(e.name))
		.map((e) => relative(CORE, join(e.parentPath, e.name)))
		.filter((f) => !f.startsWith('src/lib/server/db/'));
	expect(files.length).toBeGreaterThan(100);
	const found = [...files, 'server.ts'].filter(
		(f) => !REPOSITORY.test(f) && SCHEMA.test(readFileSync(join(CORE, f), 'utf8'))
	);
	expect(found).toEqual([]);
});

test('the pattern sees each way in', () => {
	for (const line of [
		"import { media } from '../db/schema';",
		"import { media } from './db/schema.ts';",
		"import { media } from '../db/schema.js';",
		"const s = await import('../db/schema.ts');",
		"import { eq } from 'drizzle-orm';",
		"import type { SQL } from 'drizzle-orm/sqlite-core';",
		"const s = await import('$lib/server/db/schema');"
	])
		expect(SCHEMA.test(line), line).toBe(true);
	expect(SCHEMA.test("import type { DB } from '../db/index';")).toBe(false);
	expect(REPOSITORY.test('src/lib/server/jobs/attempts-repository.ts')).toBe(true);
	expect(REPOSITORY.test('src/lib/server/media/repository.ts')).toBe(true);
	expect(REPOSITORY.test('src/lib/server/media/sidecar.ts')).toBe(false);
});
