// Migration 0028 (proposal 30 v2, PR 2): `person_logins` lands on a database that already holds kept people,
// and leaves them as they were. Staged in two runs, as in room-translation-who-can-skip.test.ts.
import { test, expect } from 'bun:test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '$lib/server/db/index';
import { runMigrations } from '$lib/server/db/migrate';
import { PeopleRepository } from '$lib/server/people/repository';

const DRIZZLE = join(import.meta.dir, '..', '..', '..', '..', 'drizzle');
const TAG = '0028_person_logins';

type Journal = { entries: { tag: string; when: number }[] };
const journal = (): Journal => JSON.parse(readFileSync(join(DRIZZLE, 'meta', '_journal.json'), 'utf8')) as Journal;

function before0028(): string {
	const dir = mkdtempSync(join(tmpdir(), 'encore-drizzle-'));
	mkdirSync(join(dir, 'meta'), { recursive: true });
	const j = journal();
	j.entries = j.entries.slice(
		0,
		j.entries.findIndex((e) => e.tag === TAG)
	);
	for (const e of j.entries) copyFileSync(join(DRIZZLE, `${e.tag}.sql`), join(dir, `${e.tag}.sql`));
	writeFileSync(join(dir, 'meta', '_journal.json'), JSON.stringify(j));
	return dir;
}

test('0028 is the latest migration and is stamped after the one before it, so the migrator applies it', () => {
	const entries = journal().entries;
	const at = entries.findIndex((e) => e.tag === TAG);
	expect(at, `${TAG} must be in the journal`).toBe(entries.length - 1);
	expect(entries[at]!.when).toBeGreaterThan(entries[at - 1]!.when);
});

test('a person kept before 0028 is still kept after it, with no login', () => {
	const staged = before0028();
	try {
		const { db } = openDb(':memory:');
		runMigrations(db, staged);
		const people = new PeopleRepository(db);
		const { person, token } = people.create('Theo', '#a796ff', 1);

		runMigrations(db, DRIZZLE);

		expect(people.byDevice(token, 2)?.person.id).toBe(person.id);
		expect(people.loginOf(person.id)).toBeNull();
		people.setLogin(person.id, 'theo', '$argon2id$stub', 3);
		expect(people.loginByUsername('theo')?.personId).toBe(person.id);
	} finally {
		rmSync(staged, { recursive: true, force: true });
	}
});

test('a username is held by one person only', () => {
	const { db } = openDb(':memory:');
	runMigrations(db, DRIZZLE);
	const people = new PeopleRepository(db);
	const a = people.create('Theo', '#a796ff', 1).person;
	const b = people.create('Maya', '#ff5cae', 1).person;
	people.setLogin(a.id, 'theo', '$argon2id$stub', 2);
	expect(() => people.setLogin(b.id, 'theo', '$argon2id$stub', 2)).toThrow();
});
