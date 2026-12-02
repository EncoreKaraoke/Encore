// `person_logins` (proposal 30 v2, PR 2): a kept person starts with no login, and a username is held by one person.
import { test, expect } from 'bun:test';
import { openDb } from '$lib/server/db/index';
import { runMigrations } from '$lib/server/db/migrate';
import { PeopleRepository } from '$lib/server/people/repository';

test('a kept person has no login until one is set', () => {
	const { db } = openDb(':memory:');
	runMigrations(db);
	const people = new PeopleRepository(db);
	const { person, token } = people.create('Theo', '#a796ff', 1);
	expect(people.byDevice(token, 2)?.person.id).toBe(person.id);
	expect(people.loginOf(person.id)).toBeNull();
	people.setLogin(person.id, 'theo', '$argon2id$stub', 3);
	expect(people.loginByUsername('theo')?.personId).toBe(person.id);
});

test('a username is held by one person only', () => {
	const { db } = openDb(':memory:');
	runMigrations(db);
	const people = new PeopleRepository(db);
	const a = people.create('Theo', '#a796ff', 1).person;
	const b = people.create('Maya', '#ff5cae', 1).person;
	people.setLogin(a.id, 'theo', '$argon2id$stub', 2);
	expect(() => people.setLogin(b.id, 'theo', '$argon2id$stub', 2)).toThrow();
});
