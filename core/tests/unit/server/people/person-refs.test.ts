// #3826: every column naming a kept person is listed once, an account merge moves them all, and Delete me leaves
// none of them naming the person.
import { test, expect } from 'bun:test';
import { count, eq, getTableColumns, getTableName, is } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import * as schema from '$lib/server/db/schema';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import {
	accountMerges,
	lyricsReports,
	nightDiscards,
	nightOptOuts,
	nights,
	performanceCheers,
	performances,
	playlists,
	rooms,
	searchLog
} from '$lib/server/db/schema';
import { PeopleRepository } from '$lib/server/people/repository';
import { PERSON_REFS, PERSON_REFS_BY_NAME, refName } from '$lib/server/people/person-refs';
import { forgetPerson } from '$lib/server/people/keep';
import { SingerRepository } from '$lib/server/singers/repository';
import { NightLog } from '$lib/server/nights/repository';
import { Playlists } from '$lib/server/playlists/repository';
import { SearchLog } from '$lib/server/songs/search-log';
import { LyricsReports } from '$lib/server/songs/lyrics-reports';
import { PresenceTracker } from '$lib/server/realtime/presence';

const T0 = 1_800_000_000_000;

/** Columns that hold a person id: each is named for one. */
const namesAPerson = (column: string) => /(^|_)person_id$/.test(column);

test('every schema column naming a person is merged: in PERSON_REFS or handled by name, once', () => {
	const found = Object.values(schema)
		.filter((t: unknown): t is SQLiteTable => is(t, SQLiteTable))
		.flatMap((t) => Object.values(getTableColumns(t)).map((c) => `${getTableName(t)}.${c.name}`))
		.filter((name) => namesAPerson(name.split('.')[1]!));
	const listed: string[] = [...PERSON_REFS.map((r) => refName(r.column)), ...PERSON_REFS_BY_NAME];
	expect(new Set(listed).size).toBe(listed.length);
	expect(found.filter((c) => !listed.includes(c))).toEqual([]);
});

/** One row per PERSON_REFS column the person can reach outside the tables the repositories write themselves. */
function seed(db: ReturnType<typeof migratedDb>, personId: string) {
	seedRows(db, { participants: ['theo', 'ana-old'], media: ['m1'] });
	db.insert(performances)
		.values({
			id: 'r1',
			roomId: 'r',
			nightId: 'n',
			singerId: 'theo',
			mediaId: 'm1',
			entryId: 'e1',
			startedAt: T0,
			endedAt: T0,
			end: 'finished',
			partnerSingerId: 'ana-old',
			partnerPersonId: personId
		})
		.run();
	db.insert(performanceCheers).values({ performanceId: 'r1', singerId: 'ana-old', personId, at: T0 }).run();
	db.insert(playlists).values({ id: 'pl1', personId, name: 'x', createdAt: T0, updatedAt: T0 }).run();
	db.insert(nightDiscards).values({ roomId: 'r', nightId: 'n', singerId: 'ana-old', personId, why: 'history' }).run();
	db.insert(searchLog).values({ id: 'q1', roomId: 'r', singerId: 'ana-old', personId, q: 'halo', at: T0 }).run();
	db.insert(lyricsReports)
		.values({
			id: 'l1',
			mediaId: 'm1',
			bySingerId: 'ana-old',
			byPersonId: personId,
			kind: 'timing',
			note: 'x',
			createdAt: T0
		})
		.run();
	db.insert(nightOptOuts).values({ personId, createdAt: T0 }).run();
	db.insert(nights)
		.values({ id: 'n', roomId: 'r', startedAt: T0, endedAt: T0, endedBySingerId: 'ana-old', endedByPersonId: personId })
		.run();
	// End the night, still inside its Undo window.
	db.insert(rooms)
		.values({ id: 'r', code: 'ABCD', createdAt: T0, endedAt: T0, endedBySingerId: 'x', endedByPersonId: personId })
		.run();
	db.insert(accountMerges)
		.values({ id: 'am1', personId: 'p-gone', intoPersonId: personId, payload: '{}', createdAt: T0, appliesAt: T0 })
		.run();
}

function naming(db: ReturnType<typeof migratedDb>, personId: string): string[] {
	return PERSON_REFS.flatMap(({ column }) => {
		const rows = db
			.select({ n: count() })
			.from(column.table as SQLiteTable)
			.where(eq(column, personId))
			.get();
		return rows?.n ? [refName(column)] : [];
	});
}

test('merge moves every PERSON_REFS column to the surviving person', () => {
	const db = migratedDb();
	const people = new PeopleRepository(db);
	const a = people.create('Ana (old phone)', 1, T0).person;
	const b = people.create('Ana', 1, T0).person;
	seed(db, a.id);
	const before = naming(db, a.id);
	expect(before).toEqual(expect.arrayContaining(['performances.partner_person_id', 'lyrics_reports.by_person_id']));
	people.merge(a.id, b.id);
	expect(naming(db, a.id)).toEqual([]);
	expect(naming(db, b.id)).toEqual(before);
});

test('Delete me leaves no PERSON_REFS column naming the person, their lyrics reports included', () => {
	const db = migratedDb();
	const people = new PeopleRepository(db);
	const singers = new SingerRepository(db);
	const ana = people.create('Ana', 1, T0).person;
	seed(db, ana.id);
	const app = {
		db,
		people,
		singers,
		nights: new NightLog(db),
		playlists: new Playlists(db),
		searchLog: new SearchLog(db),
		lyricsReports: new LyricsReports(db),
		presence: new PresenceTracker(),
		state: { entries: [] },
		now: () => T0
	};
	forgetPerson(app as never, ana.id);
	expect(naming(db, ana.id)).toEqual([]);
	expect(db.select().from(lyricsReports).all()).toEqual([]);
	// The record of a past merge names them too.
	expect(db.select().from(accountMerges).all()).toEqual([]);
});

test('#5422: a Delete me that throws part way leaves every table as it was', () => {
	const db = migratedDb();
	const people = new PeopleRepository(db);
	const ana = people.create('Ana', 1, T0).person;
	seed(db, ana.id);
	const before = naming(db, ana.id);
	const searchLog = new SearchLog(db);
	searchLog.forgetPerson = () => {
		throw new Error('disk full');
	};
	const app = {
		db,
		people,
		singers: new SingerRepository(db),
		nights: new NightLog(db),
		playlists: new Playlists(db),
		searchLog,
		lyricsReports: new LyricsReports(db),
		presence: new PresenceTracker(),
		state: { entries: [] },
		now: () => T0
	};
	expect(() => forgetPerson(app as never, ana.id)).toThrow('disk full');
	expect(naming(db, ana.id)).toEqual(before);
	expect(people.exists(ana.id)).toBe(true);
});
