// #3954: the live roster holds tonight's guests, plus anyone a turn or presence still names, never every guest the
// room has had.
import { test, expect } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository } from '$lib/server/singers/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { orderingOf } from '$lib/server/realtime/hub';
import { rosterOf, tonightSingers, type EncoreApp } from '$lib/server/app';
import { AuthoritativeState } from '$lib/server/state/store';
import { singHistoryFrom, type QueueEntry } from '$lib/contract';

const T0 = 1_700_000_000_000;
const START = T0 + 86_400_000;

function setup() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0).id;
	const singers = new SingerRepository(db);
	const presence = new PresenceTracker();
	const entries: QueueEntry[] = [];
	const app = { singers, rooms, presence, activeRoomId: room, state: { entries } } as unknown as EncoreApp;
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

test('a singer who sang tonight and adds again keeps their sing-history in the order, as on main', () => {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0).id;
	const singers = new SingerRepository(db);
	const presence = new PresenceTracker();
	rooms.start(room, START);
	const ann = singers.create('Ann', 1, START + 1, room);
	const bea = singers.create('Bea', 2, START + 2, room);
	singers.markSang(ann.id, START + 10);
	singers.markSang(bea.id, START + 20);
	presence.connect(ann.id, START + 30);
	presence.connect(bea.id, START + 30);
	const order = (listSingers: () => ReturnType<SingerRepository['listPublic']>) => {
		const state = new AuthoritativeState(undefined, 250, () => ({
			order: 'least-recently-sung' as const,
			lastSungAt: singHistoryFrom(listSingers())
		}));
		state.applyQueueOp({ op: 'line.add', entry: turn('a1', ann.id, 1) });
		state.applyQueueOp({ op: 'line.add', entry: turn('b1', bea.id, 2) });
		return state.entries.map((e) => e.singerId);
	};
	const main = order(() => singers.listPublic(room));
	const pr = order(() => rosterOf(singers, rooms, room, [], presence));
	// Ann sang longer ago, so she goes first; read as never sung, Bea would jump ahead.
	expect(main).toEqual([ann.id, bea.id]);
	expect(pr).toEqual(main);
});

const turn = (id: string, singerId: string, addedAt: number): QueueEntry =>
	({ id, mediaId: 'm1', singerId, status: 'queued', rotationSeq: -1, addedAt }) as QueueEntry;
