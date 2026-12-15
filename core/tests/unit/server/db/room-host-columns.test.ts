// D-02 on disk: the baseline `db:reset` applies builds rooms with the host columns, the room_locks and host_invites
// tables, and a seeded room with a host and one without read back through RoomRepository.host().
import { test, expect } from 'bun:test';
import { openDb } from '$lib/server/db/index';
import { runMigrations } from '$lib/server/db/migrate';
import { seedRows } from '$lib/server/db/test-db';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SingerRepository } from '$lib/server/singers/repository';

const T0 = 1_700_000_000_000;

function fresh() {
	const { db, sqlite } = openDb(':memory:');
	runMigrations(db);
	return { db, sqlite };
}

test('the baseline gives rooms host_singer_id and host_since, a room_locks row per lock, and host_invites', () => {
	const { sqlite } = fresh();
	const cols = sqlite.query('SELECT name, "notnull", dflt_value FROM pragma_table_info(\'rooms\')').all() as {
		name: string;
		notnull: number;
		dflt_value: string | null;
	}[];
	const byName = new Map(cols.map((c) => [c.name, c]));
	expect(byName.get('host_singer_id')).toMatchObject({ notnull: 0 });
	expect(byName.get('host_since')).toMatchObject({ notnull: 0 });
	expect(byName.has('host_locks')).toBe(false);
	const locks = sqlite.query("SELECT name, pk FROM pragma_table_info('room_locks')").all();
	expect(locks).toEqual([
		{ name: 'room_id', pk: 1 },
		{ name: 'control', pk: 2 }
	]);
	const fks = sqlite.query(`SELECT "table", on_delete FROM pragma_foreign_key_list('room_locks')`).all();
	expect(fks).toEqual([{ table: 'rooms', on_delete: 'CASCADE' }]);
	const invites = (sqlite.query("SELECT name FROM pragma_table_info('host_invites')").all() as { name: string }[]).map(
		(c) => c.name
	);
	expect(invites).toEqual([
		'id',
		'room_id',
		'from_singer_id',
		'asked_by',
		'to_singer_id',
		'created_at',
		'expires_at',
		'status'
	]);
});

test('the seed: a room with a host and one without read back as D-02 HostState and null', () => {
	const { db, sqlite } = fresh();
	const rooms = new RoomRepository(db);
	const hosted = rooms.create(T0);
	const open = rooms.create(T0);
	const maya = new SingerRepository(db).create('Maya', 1, T0, hosted.id);
	rooms.takeHost(hosted.id, maya.id, T0);
	rooms.setHostLocks(hosted.id, ['skip', 'line']);

	expect(rooms.host(hosted.id)).toEqual({
		by: { singerId: maya.id },
		since: new Date(T0).toISOString(),
		locks: ['skip', 'line'],
		all: false
	});
	expect(rooms.host(open.id)).toBeNull();
	// A lock row written by hand for no real control is not read.
	sqlite.query('INSERT INTO room_locks (room_id, control) VALUES (?, ?)').run(hosted.id, 'nope');
	expect(rooms.host(hosted.id)?.locks).toEqual(['skip', 'line']);
	// Someone else taking host while Maya has it changes nothing, her locks included.
	const zed = new SingerRepository(db).create('Zed', 2, T0, hosted.id);
	expect(rooms.takeHost(hosted.id, zed.id, T0 + 1).taken).toBe(true);
	expect(rooms.host(hosted.id)?.locks).toEqual(['skip', 'line']);
	// The room's delete takes its locks (#5429).
	sqlite.query('DELETE FROM rooms WHERE id = ?').run(hosted.id);
	expect(sqlite.query('SELECT count(*) AS n FROM room_locks').get()).toEqual({ n: 0 });
});

test('releasing the host clears the hosting and its locks', () => {
	const { db } = fresh();
	const rooms = new RoomRepository(db);
	const room = rooms.create(T0);
	seedRows(db, { participants: ['s1', 's2'], room: room.id });
	rooms.takeHost(room.id, 's1', T0);
	rooms.setHostLocks(room.id, ['skip']);
	rooms.releaseHost(room.id);
	expect(rooms.host(room.id)).toBeNull();
	rooms.takeHost(room.id, 's2', T0 + 1);
	expect(rooms.host(room.id)?.locks).toEqual([]);
});

test("the host's phone deleted, or pruned, takes their locks; another room's host keeps theirs", () => {
	const { db, sqlite } = fresh();
	const rooms = new RoomRepository(db);
	const singers = new SingerRepository(db);
	const [a, b] = [rooms.create(T0), rooms.create(T0)];
	seedRows(db, { participants: ['ha'], room: a.id });
	seedRows(db, { participants: ['hb'], room: b.id });
	for (const [room, host] of [
		[a, 'ha'],
		[b, 'hb']
	] as const) {
		rooms.takeHost(room.id, host, T0);
		rooms.setHostLocks(room.id, ['skip'], { all: true });
	}
	const locked = () => sqlite.query('SELECT room_id FROM room_locks').all();
	const lockAll = () => sqlite.query('SELECT id FROM rooms WHERE host_lock_all = 1').all();
	singers.delete('ha');
	expect(locked()).toEqual([{ room_id: b.id }]);
	// Lock everything goes with them too (#5774), so a later host never inherits it.
	expect(lockAll()).toEqual([{ id: b.id }]);
	expect(singers.pruneIdleGuests(T0 + 1)).toEqual(['hb']);
	expect(locked()).toEqual([]);
	expect(lockAll()).toEqual([]);
});
