// #5429: the night going on (its phase, Start the party, End the night inside its Undo, One more song) is the room's
// open `nights` row, not columns on `rooms`: one per room, `open`, then `ending`, then `closed`, and a new night's row
// takes it over from one that lapsed.
import { expect, test } from 'bun:test';
import { and, eq, ne } from 'drizzle-orm';
import { migratedDb as emptyDb, seedRows, unstartParty } from '$lib/server/db/test-db';
import { nightDiscards, nights, performances } from '$lib/server/db/schema';
import { NIGHT_GAP_MS, NightLog, UNKEPT_HOLD_MS, type Turn } from '$lib/server/nights/repository';
import { RoomRepository } from '$lib/server/rooms/repository';

const T0 = 1_700_000_000_000;
const R = 'room-1';

function setup() {
	const db = seedRows(emptyDb(), { rooms: [R], participants: ['theo'], people: ['p1'] });
	return { db, rooms: new RoomRepository(db), log: new NightLog(db) };
}

const turn = (entryId: string, startedAt: number): Turn => ({
	roomId: R,
	singerId: 'theo',
	personId: null,
	mediaId: 'm1',
	entryId,
	startedAt,
	endedAt: startedAt + 180_000,
	end: 'finished',
	keyShift: 0,
	guideLevel: null
});

type Db = ReturnType<typeof setup>['db'];
const open = (db: Db) =>
	db
		.select()
		.from(nights)
		.where(and(eq(nights.roomId, R), ne(nights.status, 'closed')))
		.all();
const statusOf = (db: Db, id: string) => db.select().from(nights).where(eq(nights.id, id)).get()?.status;

test("Start, the phase, End now and its Undo are the open night's, the row the snapshots named", () => {
	const { db, rooms, log } = setup();
	const night = log.nightOf(R, T0);
	expect(rooms.start(R, T0 + 1)).toBe(true);
	rooms.setPhase(R, { phase: 'peak', mode: 'manual', since: T0 + 2 });
	rooms.setEndAfter(R, { turnId: 'e9', bySingerId: 'theo', at: T0 + 3 });
	expect(open(db).map((n) => [n.id, n.status, n.partyStartedAt, n.phase, n.endAfterTurnId])).toEqual([
		[night, 'open', T0 + 1, 'peak', 'e9']
	]);
	rooms.setEndedAt(R, T0 + 4, { singerId: 'theo', personId: 'p1' });
	expect(statusOf(db, night)).toBe('ending');
	expect([rooms.endedAt(R), rooms.endedBy(R)]).toEqual([T0 + 4, { singerId: 'theo', personId: 'p1' }]);
	rooms.setEndedAt(R, null);
	expect(statusOf(db, night)).toBe('open');
	expect([rooms.endedAt(R), rooms.endedBy(R), rooms.startedAt(R)]).toEqual([null, null, T0 + 1]);
});

test('the close: the night is closed, and the next starts with none of its live state', () => {
	const { db, rooms, log } = setup();
	const night = log.nightOf(R, T0);
	rooms.start(R, T0);
	rooms.setPhase(R, { phase: 'late', lastCall: true, since: T0 + 1 });
	rooms.setEndedAt(R, T0 + 60_000, { singerId: 'theo' });
	log.close(R, T0 + 60_000, { singerId: 'theo' });
	rooms.closeNight(R);
	expect(statusOf(db, night)).toBe('closed');
	expect(log.lastClosed(R, 0)?.by).toEqual({ singerId: 'theo' });
	expect([rooms.startedAt(R), rooms.endedAt(R), rooms.endedBy(R), rooms.phase(R).phase]).toEqual([
		null,
		null,
		null,
		'warmup'
	]);
	const next = log.nightOf(R, T0 + 120_000);
	expect(next).not.toBe(night);
	expect(open(db).map((n) => [n.id, n.partyStartedAt, n.phase, n.lastCall])).toEqual([[next, null, 'warmup', false]]);
});

test('a snapshot between the close and its last step names a fresh next night; the closed one keeps its ender', () => {
	const { db, rooms, log } = setup();
	const night = log.nightOf(R, T0);
	rooms.start(R, T0);
	rooms.setEndedAt(R, T0 + 60_000, { singerId: 'theo' });
	log.close(R, T0 + 60_000, { singerId: 'theo' });
	const next = log.nightOf(R, T0 + 120_001);
	// Until the close's last step the night is still `ending` (#3825's marker), and every snapshot names one next night.
	expect([statusOf(db, night), rooms.endedAt(R), log.nightOf(R, T0 + 120_002)]).toEqual(['ending', T0 + 60_000, next]);
	rooms.closeNight(R);
	expect(log.lastClosed(R, 0)).toMatchObject({ id: night, by: { singerId: 'theo' } });
	expect(statusOf(db, night)).toBe('closed');
	expect(open(db).map((n) => [n.id, n.partyStartedAt, n.endedBySingerId, n.endingAt])).toEqual([
		[next, null, null, null]
	]);
});

test('a night that lapses hands its live state to the next night, which the party goes on in', () => {
	const { db, rooms, log } = setup();
	const first = log.nightOf(R, T0);
	rooms.start(R, T0);
	rooms.setPhase(R, { phase: 'peak', since: T0 + 1 });
	log.record(turn('e1', T0 + 60_000), log.take('e1'));
	const later = T0 + 240_000 + NIGHT_GAP_MS + 1;
	const second = log.nightOf(R, later);
	expect(second).not.toBe(first);
	expect(statusOf(db, first)).toBe('closed');
	expect(open(db).map((n) => [n.id, n.partyStartedAt, n.phase])).toEqual([[second, T0, 'peak']]);
	expect(rooms.startedAt(R)).toBe(T0);
	// Its first turn begins that row; the lapsed night keeps its turn and none of the live state.
	log.record(turn('e2', later + 60_000), log.take('e2'));
	expect(log.currentNight(R, later + 300_000)).toBe(second);
	expect(db.select().from(nights).where(eq(nights.id, first)).get()?.partyStartedAt).toBeNull();
});

test('a first turn with no night named takes the live state too', () => {
	const { db, rooms, log } = setup();
	rooms.start(R, T0);
	const [started] = open(db);
	log.record(turn('e1', T0 + 60_000), log.take('e1'));
	expect(log.currentNight(R, T0 + 300_000)).toBe(started!.id);
	expect(open(db).length).toBe(1);
});

test('End the night after a lapse that a stopped turn brought back: the live state comes back to that night', () => {
	const { db, rooms, log } = setup();
	log.nightOf(R, T0);
	rooms.start(R, T0);
	log.record(turn('e1', T0), log.take('e1'));
	// The gap passes with a song on stage, so the snapshot names a next night, and the song ending brings it back.
	const later = T0 + 180_000 + NIGHT_GAP_MS + 1;
	const named = log.nightOf(R, later);
	const back = { ...turn('e2', T0 + 180_000 + NIGHT_GAP_MS - 1), endedAt: later + 10 };
	log.record(back, log.take('e2'));
	const current = log.currentNight(R, later + 20)!;
	expect(current).not.toBe(named);
	rooms.setEndedAt(R, later + 30, { singerId: 'theo' });
	log.close(R, later + 30, { singerId: 'theo' });
	expect(db.select().from(nights).where(eq(nights.id, named)).get()).toBeUndefined();
	expect(open(db).map((n) => [n.id, n.status, n.partyStartedAt, n.endingAt])).toEqual([
		[current, 'ending', T0, later + 30]
	]);
	expect(rooms.endedBy(R)).toEqual({ singerId: 'theo' });
});

const THEO = { singerId: 'theo', personId: null };

test('#5774: Delete history asked in a lapse a stopped turn brought back is that night’s, and its close drops the turn', () => {
	const db = seedRows(emptyDb(), { rooms: [R], participants: ['theo', 'ana'], people: ['p1'] });
	const [rooms, log] = [new RoomRepository(db), new NightLog(db)];
	log.nightOf(R, T0);
	rooms.start(R, T0);
	log.record({ ...turn('e1', T0), singerId: 'ana' }, log.take('e1'));
	// The gap passes with Theo's song on stage: his Delete history then is for the night the snapshots name.
	const later = T0 + 180_000 + NIGHT_GAP_MS + 1;
	log.nightOf(R, later);
	log.deleteFor(THEO, R, later);
	log.record({ ...turn('e2', T0 + 180_000 + NIGHT_GAP_MS - 1), endedAt: later + 10 }, log.take('e2'));
	const current = log.currentNight(R, later + 20)!;
	rooms.setEndedAt(R, later + 30, { singerId: 'ana' });
	log.close(R, later + 30, { singerId: 'ana' });
	// Kept for the night that came back, not taken with the named row, so his turn in it goes with the night.
	const discards = db.select().from(nightDiscards).all();
	expect(discards.map((d) => [d.nightId, d.singerId, d.why])).toEqual([[current, 'theo', 'history']]);
	expect(db.select().from(performances).where(eq(performances.singerId, 'theo')).all()).toEqual([]);
});

test("#5773: a one-singer Keep off night through End the night keeps its row until it's closed", () => {
	const { db, rooms, log } = setup();
	const night = log.nightOf(R, T0);
	rooms.start(R, T0);
	log.record(turn('e1', T0), log.take('e1'));
	log.setRecording(['theo'], false, T0 + 200_000, { roomId: R, owner: THEO });
	rooms.setEndedAt(R, T0 + 300_000, { singerId: 'theo' });
	log.close(R, T0 + 300_000, { singerId: 'theo' });
	// The close's crash marker (#3825) outlives the settle, so a boot can still finish the close.
	expect([statusOf(db, night), rooms.endedAt(R)]).toEqual(['ending', T0 + 300_000]);
	rooms.closeNight(R);
	expect(statusOf(db, night)).toBe('closed');
	// Once closed and empty, the next settle drops it.
	log.historyOf(THEO, T0 + 400_000);
	expect(statusOf(db, night)).toBeUndefined();
});

test('#5773: Delete history after a lapse keeps the open night, and the party stays started', () => {
	const { db, rooms, log } = setup();
	const night = log.nightOf(R, T0);
	rooms.start(R, T0);
	rooms.setPhase(R, { phase: 'peak', since: T0 + 1 });
	log.record(turn('e1', T0), log.take('e1'));
	const later = T0 + 180_000 + NIGHT_GAP_MS + 1;
	log.deleteFor(THEO, R, T0 + 200_000);
	log.historyOf(THEO, later);
	expect(statusOf(db, night)).toBe('open');
	expect([rooms.startedAt(R), rooms.phase(R).phase]).toEqual([T0, 'peak']);
});

test('#5779: a night closed empty after its discard expired goes at boot once the hold passes', () => {
	const { db, rooms, log } = setup();
	const night = log.nightOf(R, T0);
	rooms.start(R, T0);
	log.record(turn('e1', T0), log.take('e1'));
	log.setRecording(['theo'], false, T0 + 200_000, { roomId: R, owner: THEO });
	// The lapse settles the discard while the night is still open, so it stays (#5773).
	const lapsed = T0 + 180_000 + NIGHT_GAP_MS + 1;
	log.historyOf(THEO, lapsed);
	expect(statusOf(db, night)).toBe('open');
	// The hold passes and the discard goes; only then does the next night close this one, empty.
	const held = lapsed + UNKEPT_HOLD_MS + 1;
	log.historyOf(THEO, held);
	const next = log.nightOf(R, held);
	expect([statusOf(db, night), statusOf(db, next)]).toEqual(['closed', 'open']);
	// The next boot drops it, and only it.
	new NightLog(db).settlePending(held + 1);
	expect([statusOf(db, night), statusOf(db, next)]).toEqual([undefined, 'open']);
});

test('#5779: a night End the night closed before its first song stays for cold /ended (D-39) until the hold passes', () => {
	const { db, rooms, log } = setup();
	const night = log.nightOf(R, T0);
	rooms.setEndedAt(R, T0, { singerId: 'theo' });
	log.close(R, T0, { singerId: 'theo' });
	rooms.closeNight(R);
	new NightLog(db).settlePending(T0 + 60_000);
	expect(new NightLog(db).lastClosed(R, 0)?.id).toBe(night);
	new NightLog(db).settlePending(T0 + UNKEPT_HOLD_MS + 1);
	expect(statusOf(db, night)).toBeUndefined();
});

test('a room has one night not closed, and `ending` always has its time', () => {
	const { db, rooms } = setup();
	rooms.start(R, T0);
	const second = { id: 'second', roomId: R, startedAt: T0, status: 'open' as const };
	expect(() => db.insert(nights).values(second).run()).toThrow(/UNIQUE/);
	const raw = (q: string) => () => db.$client.query(q).run(R);
	expect(raw("UPDATE nights SET status = 'ending' WHERE room_id = ?")).toThrow(/nights_ending_at/);
	expect(raw("UPDATE nights SET status = 'gone' WHERE room_id = ?")).toThrow(/nights_status/);
});

test("clearing what a room never set writes no night, and a room's live reads with none are the defaults", () => {
	const { db, rooms } = setup();
	rooms.setEndAfter(R, null);
	rooms.setEndedAt(R, null);
	unstartParty(db, R);
	rooms.setEndedPaused(R, false);
	expect(db.select().from(nights).all()).toEqual([]);
	expect(rooms.phase(R)).toEqual({ phase: 'warmup', mode: 'auto', lastCall: false, since: 0 });
	expect([rooms.startedAt(R), rooms.endedAt(R), rooms.endAfter(R), rooms.endAfterStaged(R)]).toEqual([
		null,
		null,
		null,
		false
	]);
});

test("a phase change with no time of its own opens the night on the repository's clock", () => {
	const { db } = setup();
	new RoomRepository(db, () => T0 + 5).setPhase(R, { lastCall: true });
	expect(open(db).map((n) => [n.startedAt, n.lastCall])).toEqual([[T0 + 5, true]]);
});

test('Delete me inside the Undo window: the open night no longer names who ended it (#3826)', () => {
	const { rooms, log } = setup();
	rooms.setEndedAt(R, T0, { singerId: 'theo', personId: 'p1' });
	log.forgetPerson('p1', ['theo']);
	expect([rooms.endedAt(R), rooms.endedBy(R)]).toEqual([T0, null]);
});
