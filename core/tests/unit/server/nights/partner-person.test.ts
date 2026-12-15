// #3882, #3883: a duet sung as the PARTNER follows the person: Keep me links it, and an account merge moves it.
import { test, expect } from 'bun:test';
import { migratedDb as emptyDb, seedRows } from '$lib/server/db/test-db';
import { performances } from '$lib/server/db/schema';
import { NightLog } from '$lib/server/nights/repository';
import { PeopleRepository } from '$lib/server/people/repository';

const T0 = 1_800_000_000_000;
const DAY = 86_400_000;
const migratedDb = () =>
	seedRows(emptyDb(), {
		rooms: ['r1'],
		people: ['p-ana'],
		participants: ['theo', 'ana', 'ana-old', 'ana-new', 'ana-2']
	});

function duet(log: NightLog, partnerSingerId: string, partnerPersonId: string | null) {
	log.record(
		{
			roomId: 'r1',
			singerId: 'theo',
			personId: null,
			mediaId: 'm1',
			entryId: 'e1',
			startedAt: T0,
			endedAt: T0 + 120_000,
			end: 'finished',
			keyShift: 0,
			guideLevel: null,
			partnerSingerId,
			partnerPersonId
		},
		{ keyChanges: 0, cheerers: new Map() }
	);
}

test('#3882 Keep me: a duet sung as the partner is the new person’s, in the stored row and in their history', () => {
	const db = migratedDb();
	const log = new NightLog(db);
	duet(log, 'ana', null);
	log.linkPerson('ana', 'p-ana', T0 + 200_000);
	expect(db.select().from(performances).all()[0]!.partnerPersonId).toBe('p-ana');
	// A week later, on another phone (a new singer row), Ana's nights hold the duet.
	const mine = log.historyOf({ singerId: 'ana-2', personId: 'p-ana' }, T0 + 7 * DAY);
	expect(mine.map(({ p }) => p.entryId)).toEqual(['e1']);
});

test('#3883 merge: a duet the merged-away person sang as partner becomes the surviving person’s', () => {
	const db = migratedDb();
	const people = new PeopleRepository(db);
	const log = new NightLog(db);
	const a = people.create('Ana (old phone)', 1, T0).person;
	const b = people.create('Ana', 1, T0).person;
	duet(log, 'ana-old', a.id);
	people.merge(a.id, b.id);
	expect(db.select().from(performances).all()[0]!.partnerPersonId).toBe(b.id);
	const mine = log.historyOf({ singerId: 'ana-new', personId: b.id }, T0 + 7 * DAY);
	expect(mine.map(({ p }) => p.entryId)).toEqual(['e1']);
});

test('merge: tonight’s Delete history, still waiting on the night’s end, holds for the surviving person', () => {
	const db = migratedDb();
	const people = new PeopleRepository(db);
	const log = new NightLog(db);
	const a = people.create('Ana (old phone)', 1, T0).person;
	const b = people.create('Ana', 1, T0).person;
	log.record(
		{
			roomId: 'r1',
			singerId: 'ana-old',
			personId: a.id,
			mediaId: 'm1',
			entryId: 'e1',
			startedAt: T0,
			endedAt: T0 + 120_000,
			end: 'finished',
			keyShift: 0,
			guideLevel: null,
			partnerSingerId: null,
			partnerPersonId: null
		},
		{ keyChanges: 0, cheerers: new Map() }
	);
	// Tonight is still on, so its row waits for the end; "You sang last time" already leaves it out (D-10).
	log.deleteFor({ singerId: 'ana-old', personId: a.id }, 'r1', T0 + 200_000);
	people.merge(a.id, b.id);
	log.movePerson(a.id, b.id);
	expect(log.lastNightSongs(b.id, 'another-night')).toEqual([]);
});
