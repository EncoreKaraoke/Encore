// #4346: the room's settings rows and `rooms` row are kept across ticks until a write could change them. Each writer
// path (a repository, the next night's `nights` row, a person merge's raw `tx.run`, raw SQL on the handle, a rolled-back
// transaction) is followed by a read that must see the database as it now is.
import { expect, test } from 'bun:test';
import type { Database } from 'bun:sqlite';
import { sql } from 'drizzle-orm';
import { migratedDb } from '$lib/server/db/test-db';
import { readOnce } from '$lib/server/db/row-cache';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { NightLog } from '$lib/server/nights/repository';
import { moveRefs } from '$lib/server/db/foreign-keys';
import type { DB } from '$lib/server/db/index';
import { seedRows } from '$lib/server/db/test-db';
import { participants } from '$lib/server/db/schema';

function setup() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const settings = new SettingsRepository(db);
	const room = rooms.create(1_000);
	return { db, rooms, settings, room, client: (db as unknown as { $client: Database }).$client };
}

/** How many statements `run` sends to SQLite that read `table`. */
function readsOf(db: DB, table: string, run: () => void): number {
	const client = (db as unknown as { $client: Database }).$client;
	const prepare = client.prepare;
	let n = 0;
	client.prepare = ((q: string, ...rest: unknown[]) => {
		if (/^\s*select/i.test(q) && q.includes(`from "${table}"`)) n++;
		return prepare.call(client, q, ...(rest as []));
	}) as typeof prepare;
	try {
		run();
	} finally {
		client.prepare = prepare;
	}
	return n;
}

test('a kept row is read once, across ticks, until something writes its table', async () => {
	const { db, rooms, settings, room } = setup();
	settings.getRoom(room.id);
	rooms.tvSeat(room.id);
	await Bun.sleep(1);
	expect(readsOf(db, 'room_settings', () => settings.getRoom(room.id))).toBe(0);
	expect(readsOf(db, 'rooms', () => rooms.phase(room.id))).toBe(0);
	// A write to another table forgets neither.
	db.run(sql`INSERT INTO people (id, display_name, slot, created_at) VALUES ('p0', 'P', 1, 1)`);
	expect(readsOf(db, 'rooms', () => rooms.tvSeat(room.id))).toBe(0);
});

test("a repository's write is read back, and the next reads are kept again", () => {
	const { db, rooms, settings, room } = setup();
	expect(settings.getRoom(room.id).songsPerGuest).not.toBe(5);
	settings.setRoom({ songsPerGuest: 5 }, room.id);
	expect(settings.getRoom(room.id).songsPerGuest).toBe(5);
	rooms.tvSeat(room.id);
	rooms.setTvSeat(room.id, 'tv-1');
	expect(rooms.tvSeat(room.id)).toBe('tv-1');
	expect(readsOf(db, 'rooms', () => rooms.tvSeat(room.id))).toBe(0);
	settings.setGlobal({ maxPhones: 7 });
	expect(settings.getGlobal().maxPhones).toBe(7);
});

test("naming the room's next night writes its nights row, and the kept rooms row stays kept (#5429)", () => {
	const { db, rooms, room } = setup();
	const nights = new NightLog(db);
	rooms.tvSeat(room.id);
	nights.nightOf(room.id, 2_000);
	expect(readsOf(db, 'rooms', () => rooms.tvSeat(room.id))).toBe(0);
});

test("a person merge's raw tx.run on the open night's ended_by_person_id is read back", () => {
	const { db, rooms, room } = setup();
	seedRows(db, { people: ['from', 'into'], participants: ['s1'], room: room.id });
	rooms.setEndedAt(room.id, 3_000, { singerId: 's1', personId: 'from' });
	expect(rooms.endedBy(room.id)?.personId).toBe('from');
	db.transaction((tx) => moveRefs(tx, 'people', 'from', 'into'));
	expect(rooms.endedBy(room.id)?.personId).toBe('into');
});

test("a participant's delete, blanking the rooms row through its foreign key, is read back", () => {
	const { db, rooms, room } = setup();
	seedRows(db, { participants: ['s1'], room: room.id });
	rooms.takeHost(room.id, 's1', 2_000);
	expect(rooms.host(room.id)?.by.singerId).toBe('s1');
	db.delete(participants).run();
	expect(rooms.host(room.id)).toBeNull();
});

test("the open night's row is kept like the rooms row, and a write to nights forgets it (#5429)", () => {
	const { db, rooms, room } = setup();
	rooms.setPhase(room.id, { phase: 'peak', since: 2_000 });
	rooms.phase(room.id);
	expect(readsOf(db, 'nights', () => rooms.phase(room.id))).toBe(0);
	rooms.setPhase(room.id, { phase: 'late' });
	expect(rooms.phase(room.id).phase).toBe('late');
});

test('raw SQL on the handle past every repository is read back', () => {
	const { rooms, room, client } = setup();
	rooms.setPhase(room.id, { since: 2_000 });
	expect(rooms.startedAt(room.id)).toBeNull();
	client.query('UPDATE nights SET party_started_at = 4321 WHERE room_id = ?').run(room.id);
	expect(rooms.startedAt(room.id)).toBe(4321);
	client.exec(`UPDATE nights SET party_started_at = 99 WHERE room_id = '${room.id}'`);
	expect(rooms.startedAt(room.id)).toBe(99);
});

test('a rolled-back write is never served: nothing read inside a transaction is kept', () => {
	const { db, settings, room } = setup();
	const before = settings.getRoom(room.id).songsPerGuest;
	expect(() =>
		db.transaction(() => {
			settings.setRoom({ songsPerGuest: before === 5 ? 3 : 5 }, room.id);
			// Read inside the transaction: SQLite answers with the write, which must not outlive it.
			expect(settings.getRoom(room.id).songsPerGuest).not.toBe(before);
			throw new Error('roll back');
		})
	).toThrow('roll back');
	expect(settings.getRoom(room.id).songsPerGuest).toBe(before);
});

test('nested: an inner transaction rolled back to its savepoint leaves the outer write, and nothing stale', () => {
	const { db, settings, room } = setup();
	settings.getRoom(room.id);
	db.transaction((outer) => {
		settings.setRoom({ songsPerGuest: 5 }, room.id);
		try {
			outer.transaction(() => {
				settings.setRoom({ songsPerGuest: null }, room.id);
				throw new Error('inner');
			});
		} catch {
			// The inner savepoint rolls back; the outer goes on.
		}
		expect(settings.getRoom(room.id).songsPerGuest).toBe(5);
	});
	expect(settings.getRoom(room.id).songsPerGuest).toBe(5);
});

test('a throw: a read that throws keeps nothing, and a write that throws leaves the row as stored', () => {
	const { db, rooms, room } = setup();
	expect(() =>
		readOnce(db, `rooms:${room.id}`, () => {
			throw new Error('read failed');
		})
	).toThrow('read failed');
	expect(rooms.byId(room.id)?.code).toBe(room.code);
	// A second room with the same id: the insert throws on the primary key, and the kept row still reads as stored.
	expect(() => rooms.create(1_000, { attempts: 1, mintCode: () => room.code })).toThrow();
	expect(rooms.byId(room.id)?.code).toBe(room.code);
});

test('async: a write another task makes while a reader awaits is what the reader reads next', async () => {
	const { rooms, room, client } = setup();
	rooms.setPhase(room.id, { since: 2_000 });
	// Ordered by a promise, not by which timer fires first (#5475): the reader reads, suspends until the writer says
	// it wrote, then reads again.
	let wrote!: () => void;
	const written = new Promise<void>((resolve) => (wrote = resolve));
	const reader = (async () => {
		const before = rooms.startedAt(room.id);
		await written;
		return [before, rooms.startedAt(room.id)];
	})();
	const writer = (async () => {
		await Bun.sleep(1);
		client.query('UPDATE nights SET party_started_at = 77 WHERE room_id = ?').run(room.id);
		wrote();
	})();
	await writer;
	expect(await reader).toEqual([null, 77]);
});

test("guard: every SQLite handle the server opens is openDb's, so no write reaches the database unseen", async () => {
	// A second handle on the app's file would write past the cache. Only openDb may open one; local.ts's is its own
	// in-memory search index, which holds none of the kept tables.
	const allowed = new Set(['src/lib/server/db/index.ts', 'src/lib/server/media/local.ts']);
	const opened: string[] = [];
	const core = `${import.meta.dir}/../../../..`;
	for await (const file of new Bun.Glob('{src,scripts}/**/*.{ts,js,mjs}').scan({ cwd: core })) {
		if (file.includes('.test.')) continue;
		const text = await Bun.file(`${core}/${file}`).text();
		if (/new Database\(/.test(text) && !allowed.has(file)) opened.push(file);
	}
	expect(opened).toEqual([]);
});

test('a kept row is frozen, so no reader can change it under the next one', () => {
	const { rooms, room, db } = setup();
	rooms.phase(room.id);
	const kept = (db.$client as unknown as Record<symbol, Map<string, unknown>>)[Symbol.for('encore.rowCache')]!.get(
		`rooms:${room.id}`
	);
	expect(Object.isFrozen(kept)).toBe(true);
});

test("two copies of the module (a route's bundle and server.ts) keep and forget one set of rows (#4336)", async () => {
	const path = `${import.meta.dir}/../../../../src/lib/server/db/row-cache.ts`;
	const route = await import(`${path}?route-copy`);
	const { db, settings, room } = setup();
	let reads = 0;
	route.readOnce(db, `room_settings:${room.id}`, () => ++reads);
	// server.ts's copy reads the same key: kept by the route's copy, so SQLite is not asked.
	expect(readsOf(db, 'room_settings', () => settings.hasRoom(room.id))).toBe(0);
	settings.setRoom({ songsPerGuest: 5 }, room.id);
	route.readOnce(db, `room_settings:${room.id}`, () => ++reads);
	expect(reads).toBe(2);
});
