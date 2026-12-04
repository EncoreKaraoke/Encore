// ENC-API-030 (D-06): `performances.cheers` counts people, deduped by `performance_cheers`, and a delete takes the
// cheer rows with it.
import { expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { migratedDb } from '$lib/server/db/test-db';
import { performanceCheers, performances } from '$lib/server/db/schema';
import { GUEST_NIGHTS_RETENTION_MS, NightLog, type Turn } from '$lib/server/nights/repository';

const T0 = 1_700_000_000_000;
const turn = (over: Partial<Turn> = {}): Turn => ({
	roomId: 'room-1',
	singerId: 'theo',
	personId: null,
	mediaId: 'm1',
	entryId: 'e1',
	startedAt: T0,
	endedAt: T0 + 180_000,
	end: 'finished',
	keyShift: 0,
	guideLevel: null,
	...over
});

function setup() {
	const db = migratedDb();
	const log = new NightLog(db);
	const cheers = () => db.select().from(performances).all()[0]?.cheers;
	const rows = () => db.select().from(performanceCheers).all().length;
	return { db, log, cheers, rows };
}

test('a turn stores the people who cheered, once each, however many taps', () => {
	const { log, cheers, rows } = setup();
	for (let i = 0; i < 10; i++) log.cheered('e1', 'maya', T0 + i);
	log.cheered('e1', 'jo', T0);
	log.record(turn(), log.take('e1'));
	expect(cheers()).toBe(2);
	expect(rows()).toBe(2);
});

test('a turn sung again on Try again counts someone who cheered both times once', () => {
	const { log, cheers } = setup();
	log.cheered('e1', 'maya', T0);
	log.record(turn({ end: 'failed' }), log.take('e1'));
	log.cheered('e1', 'maya', T0 + 1);
	log.cheered('e1', 'jo', T0 + 1);
	log.record(turn(), log.take('e1'));
	expect(cheers()).toBe(2);
});

test('Delete me during a song: the turn, recorded after, keeps no row of theirs and does not count them', () => {
	const { db, log, cheers } = setup();
	log.cheered('e1', 'maya-person', T0);
	log.cheered('e1', 'maya', T0);
	log.cheered('e1', 'jo', T0);
	log.forgetPerson('maya-person', ['maya']);
	log.record(turn(), log.take('e1'));
	const keys = db.select().from(performanceCheers).all();
	expect(keys.map((r) => r.personKey)).toEqual(['jo']);
	expect(cheers()).toBe(1);
});

test("deleting a performance deletes who cheered it; Delete me deletes whom you cheered, not others' counts", () => {
	const { db, log, cheers, rows } = setup();
	log.cheered('e1', 'maya', T0);
	log.cheered('e1', 'jo', T0);
	log.record(turn(), log.take('e1'));
	log.forgetPerson('maya-person', ['maya']);
	expect(rows()).toBe(1);
	expect(cheers()).toBe(2);
	expect(log.sweepGuests(T0 + 180_000 + GUEST_NIGHTS_RETENTION_MS)).toBe(1);
	expect(rows()).toBe(0);
	expect(db.select().from(performanceCheers).where(eq(performanceCheers.personKey, 'jo')).all()).toEqual([]);
});
