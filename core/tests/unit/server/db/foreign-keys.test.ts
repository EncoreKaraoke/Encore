// #5429: the database keeps every link, so Delete me, the guest prune and an account merge are each one delete or
// one move, and complete. Every column naming a participant or a person has a foreign key (but the in-memory
// queue's snapshot); the prune reaches every row the old 26-way EXISTS kept a guest for; Delete me leaves no row
// naming the person or a phone of theirs it deleted; a merge leaves none naming the merged person.
import { expect, spyOn, test } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { count, eq, getTableColumns, getTableName, inArray, is, sql, type Column } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { DB } from '$lib/server/db/index';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { columnsPointingAt } from '$lib/server/db/foreign-keys';
import * as schema from '$lib/server/db/schema';
import {
	accountMerges,
	crates,
	hostAsks,
	hostInvites,
	jobs,
	lyricsReports,
	needsYouSeen,
	nightDiscards,
	nightOptOuts,
	nights,
	participants,
	performanceCheers,
	performances,
	personDevices,
	personLogins,
	playbackState,
	playlists,
	queueEntries,
	roomCheckState,
	roomGrants,
	rooms,
	searchLog,
	songPrefs
} from '$lib/server/db/schema';
import { forgetPerson, keepSinger } from '$lib/server/people/keep';
import { PeopleRepository } from '$lib/server/people/repository';
import { SingerRepository } from '$lib/server/singers/repository';
import { NightLog } from '$lib/server/nights/repository';
import { sweepGuestNights } from '$lib/server/nights/service';
import { Playlists } from '$lib/server/playlists/repository';
import { SearchLog } from '$lib/server/songs/search-log-repository';
import { LyricsReports } from '$lib/server/songs/lyrics-reports-repository';
import { Crates } from '$lib/server/crates/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { AuthoritativeState } from '$lib/server/state/store';
import type { QueueEntry } from '$lib/contract';

const R = 'room-1';
const DAY = 86_400_000;
const NOW = 200 * DAY;
const name = (c: Column) => `${getTableName(c.table)}.${c.name}`;
const names = (cs: { table: string; column: string }[]) => cs.map((c) => `${c.table}.${c.column}`).sort();

/** Columns naming a participant or person with no foreign key, each for its reason. */
const NO_KEY = [
	// The in-memory queue's snapshot, written whole every flush: the live queue keeps its singers.
	'queue_entries.singer_id',
	'queue_entries.partner_singer_id',
	'playback_state.paused_by',
	// The same snapshot's who-set-the-key and guide (#5674); the guest prune keeps who they name, as `paused_by`.
	'playback_state.key_by',
	'playback_state.guide_by',
	// An `admin:` label, never a participant.
	'lyrics_reports.closed_by',
	// The record of a merge outlives the person merged away; `PeopleRepository.delete` clears it by name.
	'account_merges.person_id',
	'account_merges.into_person_id'
];
const SNAPSHOT = new Set(NO_KEY.slice(0, 3));

/** The 25 columns the guest prune's EXISTS named before #5429 (`SINGER_REFS`), where they are now: `rooms`' two live
 *  night ones are on `nights` (5c), whose `ended_by_singer_id` it already named. */
const OLD_PRUNE: Column[] = [
	performances.singerId,
	performances.partnerSingerId,
	performanceCheers.singerId,
	queueEntries.singerId,
	queueEntries.partnerSingerId,
	jobs.singerId,
	nights.endedBySingerId,
	nightOptOuts.singerId,
	playlists.singerId,
	nightDiscards.singerId,
	lyricsReports.bySingerId,
	searchLog.singerId,
	crates.createdBy,
	needsYouSeen.seenBy,
	rooms.hostSingerId,
	rooms.featuredBy,
	nights.endAfterBySingerId,
	roomCheckState.hiddenBy,
	roomCheckState.askedBy,
	hostInvites.fromSingerId,
	hostInvites.toSingerId,
	hostInvites.askedBy,
	hostAsks.singerId,
	playbackState.pausedBy,
	// Newer than the EXISTS, held to the same rule: a guest's saved key and guide go with them (NEW-05).
	songPrefs.singerId,
	// #6222: what the host let a guest through a lock goes with them.
	roomGrants.singerId
];

/** A valid row of each table with id `k`, naming `h` wherever a participant must be named. */
function base(t: SQLiteTable, k: string): Record<string, unknown> {
	const turn = { roomId: R, nightId: 'n', mediaId: 'm', startedAt: 1, endedAt: 2, end: 'finished' };
	const rows = new Map<SQLiteTable, Record<string, unknown>>([
		[performances, { ...turn, id: k, entryId: k, singerId: 'h' }],
		[performanceCheers, { performanceId: 'pf-h', singerId: 'h', at: 1 }],
		[queueEntries, { id: k, mediaId: 'm', singerId: 'h', rotationSeq: 1, addedAt: 1, roomId: R }],
		[jobs, { id: k, mediaId: 'm', jobType: 'stems', createdAt: 1, updatedAt: 1 }],
		[nights, { id: k, roomId: R, startedAt: 1, endedAt: 2 }],
		[nightOptOuts, { createdAt: 1 }],
		[playlists, { id: k, name: 'x', createdAt: 1, updatedAt: 1 }],
		[songPrefs, { mediaId: k, updatedAt: 1 }],
		[nightDiscards, { roomId: R, nightId: 'n', singerId: 'h', why: 'history' }],
		[lyricsReports, { id: k, mediaId: 'm', bySingerId: 'h', kind: 'timing', createdAt: 1 }],
		[searchLog, { id: k, roomId: R, singerId: 'h', q: 'x', at: 1 }],
		[crates, { id: k, roomId: R, name: 'x', position: 0, createdAt: 1, updatedAt: 1 }],
		[needsYouSeen, { itemId: k, seenAt: 1 }],
		[roomCheckState, { roomId: R, checkId: k }],
		[hostInvites, { id: k, roomId: R, askedBy: 'h', toSingerId: 'h', createdAt: 1, expiresAt: 2 }],
		[hostAsks, { roomId: R, singerId: 'h', control: k, at: 1 }],
		[roomGrants, { roomId: R, singerId: 'h', control: k }],
		[playbackState, { roomId: R }],
		[personDevices, { id: k, tokenHash: k, createdAt: 1, lastSeenAt: 1 }],
		[personLogins, { username: k, passwordHash: 'x', createdAt: 1, updatedAt: 1 }]
	]);
	const row = rows.get(t);
	if (!row) throw new Error(`no base row for ${getTableName(t)}: add one`);
	return row;
}

/** One row naming `id` in column `c` (on `rooms`, the room's own row). Answers the column's name. */
function seed(db: DB, c: Column, id: string): string {
	const t = c.table as SQLiteTable;
	const key = Object.entries(getTableColumns(t)).find(([, col]) => col === c)![0];
	if (t === rooms) db.run(sql`UPDATE rooms SET ${sql.identifier(c.name)} = ${id} WHERE id = ${R}`);
	else
		db.insert(t)
			.values({ ...base(t, `${name(c)}:${id}`), [key]: id })
			.run();
	return name(c);
}

function naming(db: DB, table: string, column: string, id: string): number {
	const [t, c] = [sql.identifier(table), sql.identifier(column)];
	return db.all<{ n: number }>(sql`SELECT count(*) AS n FROM ${t} WHERE ${c} = ${id}`)[0]!.n;
}

/** The columns pointing at `parent` that still name `id`. */
const namingAny = (db: DB, parent: string, id: string) =>
	names(columnsPointingAt(db, parent).filter((c) => naming(db, c.table, c.column, id) > 0));

/** Every schema column, by `table.column`. */
const COLUMNS = new Map(
	Object.values(schema)
		.filter((t: unknown): t is SQLiteTable => is(t, SQLiteTable))
		.flatMap((t) => Object.values(getTableColumns(t)).map((c) => [name(c), c] as const))
);

function db0(): DB {
	const db = seedRows(migratedDb(), { media: ['m'], people: ['P', 'Q'], participants: ['h'], nights: ['n'], room: R });
	db.insert(performances)
		.values(base(performances, 'pf-h') as never)
		.run();
	return db;
}

const queued = (singerId: string) => {
	const state = new AuthoritativeState();
	const entry = { id: 'e1', mediaId: 'm', singerId, status: 'queued', rotationSeq: 1, addedAt: 1 };
	state.hydrate([entry as QueueEntry], null);
	return state;
};

test('every column naming a participant or a person has a foreign key, but the few that say why not', () => {
	const db = db0();
	const keys = new Set(names([...columnsPointingAt(db, 'participants'), ...columnsPointingAt(db, 'people')]));
	const named = /(^|_)(singer_id|person_id|by)$/;
	const unkeyed = [...COLUMNS.keys()].filter((c) => named.test(c.split('.')[1]!) && !keys.has(c));
	expect(unkeyed.sort()).toEqual([...NO_KEY].sort());
});

test("the guest prune's delete reaches every row the old 26-way EXISTS kept a guest for", () => {
	const db = db0();
	db.update(participants).set({ joinedAt: NOW }).where(eq(participants.id, 'h')).run();
	// `g` is named in every keyed column; `q`, in the live queue's snapshot, is in the room's queue right now.
	seedRows(db, { participants: ['g', 'q'], room: R });
	const keyed = OLD_PRUNE.filter((c) => !SNAPSHOT.has(name(c)));
	for (const c of keyed) seed(db, c, 'g');
	for (const c of OLD_PRUNE.filter((c) => SNAPSHOT.has(name(c)))) seed(db, c, 'q');
	// The columns with a key to `participants` are exactly those the prune used to check, less the snapshot's.
	expect(keyed.map(name).sort()).toEqual(names(columnsPointingAt(db, 'participants')));
	expect(namingAny(db, 'participants', 'g').length).toBe(keyed.length);
	const singers = new SingerRepository(db);
	const app = {
		db,
		singers,
		state: queued('q'),
		nights: new NightLog(db),
		playlists: new Playlists(db),
		searchLog: new SearchLog(db),
		crates: new Crates(db),
		presence: new PresenceTracker(),
		now: () => NOW
	};
	const warn = spyOn(console, 'warn');
	const log = spyOn(console, 'log').mockImplementation(() => {});
	try {
		sweepGuestNights(app as never);
		expect(warn).not.toHaveBeenCalled();
	} finally {
		warn.mockRestore();
		log.mockRestore();
	}
	expect(singers.byId('g')).toBeNull();
	expect(namingAny(db, 'participants', 'g')).toEqual([]);
	// What a set-null key keeps stays, naming nobody: a lyrics report is the admin's to read.
	const report = db.select().from(lyricsReports).where(eq(lyricsReports.mediaId, 'm')).all();
	expect(report.map((r) => r.bySingerId)).toEqual([null]);
	for (const id of ['q', 'h']) expect(singers.byId(id)?.id).toBe(id);
});

/** Delete me's world: `P` kept on `stay` (the phone asking), `old` (another night) and `hold` (a turn in the
 *  queue); a row naming `P` in every column pointing at `people`, and `old` in every one pointing at a phone. */
function deleteMeWorld() {
	const db = db0();
	const phones = ['stay', 'old', 'hold'];
	seedRows(db, { participants: phones, room: R });
	db.update(participants).set({ personId: 'P' }).where(inArray(participants.id, phones)).run();
	const seeded = new Set(['participants.person_id']);
	for (const { table, column } of columnsPointingAt(db, 'people'))
		if (table !== 'participants') seeded.add(seed(db, COLUMNS.get(`${table}.${column}`)!, 'P'));
	for (const { table, column } of columnsPointingAt(db, 'participants'))
		seed(db, COLUMNS.get(`${table}.${column}`)!, 'old');
	const merge = { id: 'am', personId: 'Q', intoPersonId: 'P', payload: '{}', createdAt: 1, appliesAt: 1 };
	db.insert(accountMerges).values(merge).run();
	const people = new PeopleRepository(db);
	const app = {
		db,
		people,
		singers: new SingerRepository(db),
		nights: new NightLog(db),
		playlists: new Playlists(db),
		presence: new PresenceTracker(),
		state: queued('hold'),
		outbox: quietOutbox(),
		now: () => NOW
	};
	return { db, app, people, seeded };
}

test('Delete me: no row names the person or a phone of theirs it deleted; the phones staying tonight are guests', () => {
	const { db, app, people, seeded } = deleteMeWorld();
	// Every column pointing at `people` has a row naming them, so a new one can't go unchecked.
	expect([...seeded].sort()).toEqual(names(columnsPointingAt(db, 'people')));
	expect(namingAny(db, 'people', 'P').length).toBe(seeded.size);
	forgetPerson(app as never, 'P', 'stay');
	expect(people.exists('P')).toBe(false);
	expect(namingAny(db, 'people', 'P')).toEqual([]);
	expect(app.singers.byId('old')).toBeNull();
	expect(namingAny(db, 'participants', 'old')).toEqual([]);
	for (const id of ['stay', 'hold']) expect(app.singers.byId(id)?.personId).toBeNull();
	expect(db.select({ n: count() }).from(accountMerges).get()?.n).toBe(0);
});

test("Keep me stamps tonight's rows so far with the person, so a Delete me on the same phone takes them too", () => {
	const db = db0();
	seedRows(db, { participants: ['stay'], room: R });
	for (const c of [searchLog.singerId, lyricsReports.bySingerId, nightDiscards.singerId, performances.singerId])
		seed(db, c, 'stay');
	db.insert(performanceCheers).values({ performanceId: 'pf-h', singerId: 'stay', at: 1 }).run();
	const singers = new SingerRepository(db);
	const app = {
		db,
		singers,
		people: new PeopleRepository(db),
		nights: new NightLog(db),
		playlists: new Playlists(db),
		searchLog: new SearchLog(db),
		lyricsReports: new LyricsReports(db),
		presence: new PresenceTracker(),
		state: new AuthoritativeState(),
		outbox: quietOutbox(),
		now: () => NOW
	};
	const { person } = keepSinger(app as never, singers.byId('stay')!);
	forgetPerson(app as never, person.id, 'stay');
	expect(singers.byId('stay')?.personId).toBeNull();
	expect(namingAny(db, 'participants', 'stay')).toEqual([]);
});

test('#5422: a Delete me that throws part way leaves every row as it was', () => {
	const { db, app, people } = deleteMeWorld();
	const before = namingAny(db, 'people', 'P');
	people.delete = () => {
		throw new Error('disk full');
	};
	expect(() => forgetPerson(app as never, 'P', 'stay')).toThrow('disk full');
	expect(namingAny(db, 'people', 'P')).toEqual(before);
	expect(app.singers.byId('old')?.personId).toBe('P');
});

test("a merge moves every column pointing at the person; where the survivor has its own row, the survivor's stays", () => {
	const { db, people, seeded } = deleteMeWorld();
	db.delete(accountMerges).run();
	// The survivor's own login and "Don't keep my nights", so those two keep theirs and drop the merged person's.
	seed(db, personLogins.personId, 'Q');
	seed(db, nightOptOuts.personId, 'Q');
	const moved = namingAny(db, 'people', 'P');
	expect(moved.length).toBe(seeded.size);
	people.merge('P', 'Q');
	expect(namingAny(db, 'people', 'P')).toEqual([]);
	expect(namingAny(db, 'people', 'Q')).toEqual(moved);
	const logins = db.select().from(personLogins).all();
	expect(logins.map((l) => l.username)).toEqual(['person_logins.person_id:Q']);
});
