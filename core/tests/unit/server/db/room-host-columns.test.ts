// D-02 on disk: the baseline `db:reset` applies builds rooms with the host and lock columns and the host_invites
// table, and a seeded room with a host and one without read back through RoomRepository.host().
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

test('the baseline gives rooms host_singer_id, host_since and host_locks (default "[]"), and host_invites', () => {
	const { sqlite } = fresh();
	const cols = sqlite.query('SELECT name, "notnull", dflt_value FROM pragma_table_info(\'rooms\')').all() as {
		name: string;
		notnull: number;
		dflt_value: string | null;
	}[];
	const byName = new Map(cols.map((c) => [c.name, c]));
	expect(byName.get('host_singer_id')).toMatchObject({ notnull: 0 });
	expect(byName.get('host_since')).toMatchObject({ notnull: 0 });
	expect(byName.get('host_locks')).toMatchObject({ notnull: 1, dflt_value: "'[]'" });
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
	// A row written by hand with junk in host_locks keeps only real controls.
	sqlite.query('UPDATE rooms SET host_locks = ? WHERE id = ?').run('["skip","nope",3]', hosted.id);
	expect(rooms.host(hosted.id)?.locks).toEqual(['skip']);
	sqlite.query('UPDATE rooms SET host_locks = ? WHERE id = ?').run('not json', hosted.id);
	expect(rooms.host(hosted.id)?.locks).toEqual([]);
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
