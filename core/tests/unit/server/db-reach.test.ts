// #5430 slice 7: routes and domain code reach the database only through the repositories. `compose.ts` builds them
// from its own local `db`, so no file needs to read a `.db` member.
import { test, expect } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const CORE = join(import.meta.dir, '../../..');

/** A member `.db` read on anything but a repository's own `this`. */
const REACH = /(?<!\bthis)\.db\b/;

const ALLOWED: Record<string, string> = {
	// shortcut: forget-me's writes are one transaction across six repositories (#5422); a unit-of-work port replaces
	// it when the domains take their own Deps (#5430 slices 5-6).
	'src/lib/server/people/keep.ts': 'one transaction across repositories',
	'src/lib/server/ws/room.ts': 'reads the database file path, not the data'
};

function serverFiles(): string[] {
	const files = readdirSync(join(CORE, 'src'), { recursive: true, withFileTypes: true })
		.filter((e) => e.isFile() && /\.ts$/.test(e.name))
		.map((e) => relative(CORE, join(e.parentPath, e.name)))
		.filter((f) => f.startsWith('src/lib/server/') || f.startsWith('src/routes/') || f === 'src/hooks.server.ts')
		.filter((f) => !f.startsWith('src/lib/server/db/'));
	return [...files, 'server.ts'];
}

test('no route or domain file reads the raw database', () => {
	const files = serverFiles();
	expect(files.length).toBeGreaterThan(100);
	const found = files.filter((f) => !(f in ALLOWED) && REACH.test(readFileSync(join(CORE, f), 'utf8')));
	expect(found).toEqual([]);
});

test('CONTROL: the pattern finds a reach-in and passes a repository', () => {
	expect(REACH.test('app.db.select().from(merges).all();')).toBe(true);
	expect(REACH.test('const { x } = getApp().db;')).toBe(true);
	expect(REACH.test('this.db.select().from(globalSettings).all();')).toBe(false);
});
