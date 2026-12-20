// #3954: the live roster holds tonight's guests, plus anyone a turn or presence still names, never every guest the
// room has had.
import { test, expect, spyOn } from 'bun:test';
import { and, eq, gte, inArray, or } from 'drizzle-orm';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { participants, personLogins } from '$lib/server/db/schema';
import { PeopleRepository } from '$lib/server/people/repository';
import { SingerRepository } from '$lib/server/singers/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { orderingOf } from '$lib/server/realtime/queue-refusals';
import { tonightSingers } from '$lib/server/app';
import type { QueueEntry } from '$lib/contract';

const T0 = 1_700_000_000_000;
const START = T0 + 86_400_000;

function setup() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0).id;
	const singers = new SingerRepository(db);
	const presence = new PresenceTracker();
	const entries: QueueEntry[] = [];
	const app = { singers, rooms, presence, activeRoomId: room, state: { entries } } as unknown as Parameters<
		typeof tonightSingers
	>[0];
	const ids = () => tonightSingers(app).map((s) => s.id);
	return { singers, rooms, room, presence, entries, ids };
}

test('a past guest is out of the roster; tonight’s joiner, a queued past guest and a present one are in', () => {
	const { singers, rooms, room, presence, entries, ids } = setup();
	const old = singers.create('Old', 1, T0, room);
	const queued = singers.create('Queued', 2, T0, room);
	const partner = singers.create('Partner', 3, T0, room);
	const here = singers.create('Here', 4, T0, room);
	rooms.start(room, START);
	const fresh = singers.create('Fresh', 5, START + 1, room);
	entries.push({ singerId: queued.id, partnerId: partner.id } as QueueEntry);
	presence.connect(here.id, START);

	expect(ids().sort()).toEqual([queued.id, partner.id, here.id, fresh.id].sort());
	expect(ids()).not.toContain(old.id);
});

test('before Start, the roster is only who a turn or presence names', () => {
	const { singers, room, presence, ids } = setup();
	singers.create('Old', 1, T0, room);
	const here = singers.create('Here', 2, T0 + 5, room);
	presence.connect(here.id, T0 + 5);
	expect(ids()).toEqual([here.id]);
});

test('the ordering still reads the sing-history of a past guest whose turn is queued', () => {
	const { singers, room } = setup();
	const old = singers.create('Old', 1, T0, room);
	singers.markSang(old.id, T0 + 10);
	singers.create('Other', 2, T0, room);
	const ordering = orderingOf({ listSingers: () => singers.listTonight(room, START, [old.id]) });
	expect([...ordering.lastSungAt!.entries()]).toEqual([[old.id, T0 + 10]]);
});

// #4246: every room broadcast (one per phone reaction mid-song) reads the roster, and Drizzle built and prepared its
// select each time, with an IN list as long as the kept ids. One statement, the ids as one JSON parameter: the same
// rows in the same order as the query it replaces, before Start and after.
test('the roster query is built once, and answers as the per-call query did', () => {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0).id;
	const other = 'another-room';
	seedRows(db, { rooms: [other] });
	const repo = new SingerRepository(db);
	const a = repo.create('A', 1, T0, room);
	const b = repo.create('B', 2, T0 + 1, room);
	const c = repo.create('C', 3, START + 5, room);
	const d = repo.create('D', 4, START + 9, room);
	const elsewhere = repo.create('E', 5, START + 9, other);
	const before = (roomId: string, since: number | null, keep: string[]) => {
		const kept = inArray(participants.id, keep);
		const where = since === null ? kept : or(gte(participants.joinedAt, since), kept);
		return db
			.select()
			.from(participants)
			.where(and(eq(participants.roomId, roomId), where))
			.all()
			.map((r) => r.id);
	};
	const cases: [number | null, string[]][] = [
		[null, []],
		[null, [b.id, a.id]],
		[null, [d.id, d.id, elsewhere.id, 'nobody']],
		[START, []],
		[START, [b.id]],
		[START, [a.id, c.id, elsewhere.id]],
		[START + 6, [b.id, a.id]]
	];
	const now = () => cases.map(([since, keep]) => repo.listTonight(room, since, keep).map((s) => s.id));
	const expected = cases.map(([since, keep]) => before(room, since, keep));
	expect(now()).toEqual(expected);
	const select = spyOn(db, 'select');
	expect(now(), 'still the same rows').toEqual(expected);
	expect(select, 'no query built again').not.toHaveBeenCalled();
});

test('the admin name query is built once, and sees an admin added later', () => {
	const db = migratedDb();
	const people = new PeopleRepository(db);
	expect(people.adminName()).toBeNull();
	const ruth = people.create('Ruth', 1, T0);
	const select = spyOn(db, 'select');
	db.insert(personLogins)
		.values({
			personId: ruth.person.id,
			username: 'ruth',
			passwordHash: 'x',
			admin: true,
			createdAt: T0,
			updatedAt: T0
		})
		.run();
	expect(people.adminName()).toBe('Ruth');
	expect(select, 'no query built again').not.toHaveBeenCalled();
});
