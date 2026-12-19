// #5430 slice 7: routes and domain code reach the database only through the repositories. `compose.ts` builds them
// from its own local `db`, so no file needs to read a `.db` member.
import { test, expect } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const CORE = join(import.meta.dir, '../../..');

/** A member `.db` read on anything but a repository's own `this`. */
const REACH = /(?<!\bthis)\.db\b/;
/** A `db` taken out by destructuring: `const { db } = app`, `({ db }) =>`, `({ db }: App) =>` (#5743). */
const DESTRUCTURE = /\{[^{}]*\bdb\b[^{}]*\}\s*(?:=(?![=>])|(?::[^)]*)?\)\s*=>)/;

/** The lines still allowed to reach it, by file: each line, not the whole file (#5743). */
const ALLOWED: Record<string, string[]> = {
	// The composition root opens the database and builds every repository from it.
	'src/lib/server/compose.ts': ['const { db } = openDb(dbPath);'],
	// shortcut: forget-me's writes are one transaction across six repositories (#5422); a unit-of-work port replaces
	// it when the domains take their own Deps (#5430).
	'src/lib/server/people/keep.ts': ['app.db.transaction(() => {'],
	// The database file's path, not its data.
	'src/lib/server/ws/room-ops.ts': ['const dbFile = (app.db as']
};

function serverFiles(): string[] {
	const files = readdirSync(join(CORE, 'src'), { recursive: true, withFileTypes: true })
		.filter((e) => e.isFile() && /\.ts$/.test(e.name))
		.map((e) => relative(CORE, join(e.parentPath, e.name)))
		.filter((f) => f.startsWith('src/lib/server/') || f.startsWith('src/routes/') || f === 'src/hooks.server.ts')
		.filter((f) => !f.startsWith('src/lib/server/db/'));
	return [...files, 'server.ts'];
}

const reaches = (line: string) => REACH.test(line) || DESTRUCTURE.test(line);

test('no route or domain file reads the raw database', () => {
	const files = serverFiles();
	expect(files.length).toBeGreaterThan(100);
	const found = files.flatMap((f) =>
		readFileSync(join(CORE, f), 'utf8')
			.split('\n')
			.map((line, i) => ({ line, at: `${f}:${i + 1}` }))
			.filter(({ line }) => reaches(line) && !(ALLOWED[f] ?? []).some((ok) => line.includes(ok)))
			.map(({ at }) => at)
	);
	expect(found).toEqual([]);
});

test('every allowed line is still there, so a stale allowance is dropped', () => {
	for (const [f, lines] of Object.entries(ALLOWED)) {
		const src = readFileSync(join(CORE, f), 'utf8');
		for (const ok of lines) expect(src.includes(ok)).toBe(true);
	}
});

test('CONTROL: the pattern finds a reach-in and passes a repository', () => {
	expect(reaches('app.db.select().from(merges).all();')).toBe(true);
	expect(reaches('const { x } = getApp().db;')).toBe(true);
	expect(reaches('const { db } = app;')).toBe(true);
	expect(reaches('const { db, state } = getApp();')).toBe(true);
	expect(reaches('const wipe = ({ db }: EncoreApp) => db.delete(x);')).toBe(true);
	expect(reaches('this.db.select().from(globalSettings).all();')).toBe(false);
	expect(reaches('const repo = new MediaRepository({ db });')).toBe(false);
});
