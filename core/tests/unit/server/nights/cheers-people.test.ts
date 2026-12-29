// ENC-API-030 (D-06): `performances.cheers` counts people, deduped by `performance_cheers`, and a delete takes the
// cheer rows with it. The guest sweep takes only a guest's turns: the night rows, which name no one, stay.
import { expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { nights, participants, performanceCheers, performances } from '$lib/server/db/schema';
import { GUEST_NIGHTS_RETENTION_MS, NightLog, type Turn } from '$lib/server/nights/repository';
import { PeopleRepository } from '$lib/server/people/repository';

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
const maya = { singerId: 'maya' };
const jo = { singerId: 'jo' };
/** Maya kept: her participant row and her person. */
const mayaKept = { singerId: 'maya', personId: 'maya-person' };

function setup() {
	const db = seedRows(migratedDb(), {
		people: ['p1', 'maya-person'],
		participants: ['theo', 'ana', 'maya', 'jo'],
		room: 'room-1'
	});
	const log = new NightLog(db);
	const cheers = () => db.select().from(performances).all()[0]?.cheers;
	const rows = () => db.select().from(performanceCheers).all().length;
	return { db, log, cheers, rows };
}

test('a turn stores the people who cheered, once each, however many taps', () => {
	const { log, cheers, rows } = setup();
	for (let i = 0; i < 10; i++) log.cheered('e1', maya, T0 + i);
	log.cheered('e1', jo, T0);
	log.record(turn(), log.take('e1'));
	expect(cheers()).toBe(2);
	expect(rows()).toBe(2);
});

test('#6331: a late cheer reaches the turn that just ended, written or not, and counts a new person only', () => {
	const { log, cheers, rows } = setup();
	log.cheered('e1', maya, T0);
	const counts = log.take('e1', { singerIds: ['theo'], at: T0 + 180_000 });
	expect(log.justEnded).toEqual({ turnId: 'e1', singerIds: ['theo'], endedAt: T0 + 180_000 });
	// Before the deferred write: into the counts the write reads.
	log.lateCheered('e1', jo, T0 + 180_100);
	log.record(turn(), counts);
	expect(cheers()).toBe(2);
	// After it: onto the row; someone already counted adds no one.
	log.lateCheered('e1', maya, T0 + 180_200, 3);
	log.lateCheered('e1', { singerId: 'ana' }, T0 + 180_300);
	expect(cheers()).toBe(3);
	expect(rows()).toBe(3);
	// Only the turn that just ended.
	log.lateCheered('e0', { singerId: 'theo' }, T0 + 180_300);
	expect(rows()).toBe(3);
});

test('a turn sung again on Try again counts someone who cheered both times once', () => {
	const { log, cheers } = setup();
	log.cheered('e1', maya, T0);
	log.record(turn({ end: 'failed' }), log.take('e1'));
	log.cheered('e1', maya, T0 + 1);
	log.cheered('e1', jo, T0 + 1);
	log.record(turn(), log.take('e1'));
	expect(cheers()).toBe(2);
});

test('a kept person counts once across their phones: the row names the person', () => {
	const { db, log, cheers } = setup();
	log.cheered('e1', mayaKept, T0);
	log.cheered('e1', { singerId: 'ana', personId: 'maya-person' }, T0 + 1);
	log.record(turn(), log.take('e1'));
	expect(cheers()).toBe(1);
	const named = db.select().from(performanceCheers).all();
	expect(named.map((r) => r.personId)).toEqual(['maya-person']);
});

test('an account merge during a song: the turn is recorded and the merged person counts once', () => {
	const { db, log, cheers } = setup();
	log.cheered('e1', mayaKept, T0);
	log.cheered('e1', { singerId: 'ana', personId: 'p1' }, T0 + 1);
	new PeopleRepository(db).merge('maya-person', 'p1');
	log.movePerson('maya-person', 'p1');
	log.record(turn(), log.take('e1'));
	expect(cheers()).toBe(1);
	const named = db.select().from(performanceCheers).all();
	expect(named.map((r) => r.personId)).toEqual(['p1']);
});

test('Delete me during a song: the turn, recorded after, keeps no row of theirs and does not count them', () => {
	const { db, log, cheers } = setup();
	log.cheered('e1', mayaKept, T0);
	log.cheered('e1', jo, T0);
	log.forgetPerson('maya-person', ['maya']);
	log.record(turn(), log.take('e1'));
	const keys = db.select().from(performanceCheers).all();
	expect(keys.map((r) => r.singerId)).toEqual(['jo']);
	expect(cheers()).toBe(1);
});

test('a guest pruned during a song (#5617): the turn is recorded without their cheer, not refused', () => {
	const { db, log, cheers } = setup();
	log.cheered('e1', jo, T0);
	log.cheered('e1', maya, T0);
	db.delete(participants).where(eq(participants.id, 'jo')).run();
	log.forgetGuests(['jo']);
	log.record(turn(), log.take('e1'));
	expect(cheers()).toBe(1);
	const keys = db.select().from(performanceCheers).all();
	expect(keys.map((r) => r.singerId)).toEqual(['maya']);
});

test("deleting a performance deletes who cheered it; Delete me deletes whom you cheered, not others' counts", () => {
	const { db, log, cheers, rows } = setup();
	log.cheered('e1', maya, T0);
	log.cheered('e1', jo, T0);
	log.record(turn(), log.take('e1'));
	// Delete me (`forgetPerson`, people/keep.ts): the log's part, then her phone's row and her person go.
	log.forgetPerson('maya-person', ['maya']);
	db.delete(participants).where(eq(participants.id, 'maya')).run();
	new PeopleRepository(db).delete('maya-person');
	expect(rows()).toBe(1);
	expect(cheers()).toBe(2);
	expect(log.sweepGuests(T0 + 180_000 + GUEST_NIGHTS_RETENTION_MS)).toBe(1);
	expect(rows()).toBe(0);
	expect(db.select().from(performanceCheers).where(eq(performanceCheers.singerId, 'jo')).all()).toEqual([]);
});

test("the guest sweep takes a guest's turn and keeps a kept person's, and the night rows stay", () => {
	const { db, log } = setup();
	log.record(turn({ singerId: 'ana', entryId: 'e1' }), log.take('e1'));
	log.record(turn({ personId: 'p1', entryId: 'e2', startedAt: T0 + 1, endedAt: T0 + 180_001 }), log.take('e2'));
	const before = db.select().from(nights).all();
	expect(before.length).toBeGreaterThan(0);
	expect(log.sweepGuests(T0 + 180_001 + GUEST_NIGHTS_RETENTION_MS)).toBe(1);
	const singers = db.select().from(performances).all();
	expect(singers.map((p) => p.singerId)).toEqual(['theo']);
	expect(db.select().from(nights).all()).toEqual(before);
});
