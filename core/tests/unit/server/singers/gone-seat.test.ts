// #5300: a `gone` seat gave its name and its place back. Its old session must not take them up again once someone
// else has them, or the room holds two people of one name, or more phones than the cap.
//
// BASE-RED: on origin/main `joinedSinger` returns the gone Sam in the first and third cases.
import { test, expect, afterEach } from 'bun:test';
import { joinedSinger } from '$lib/server/host-gate';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SingerRepository } from '$lib/server/singers/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { AuthoritativeState } from '$lib/server/state/store';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { migratedDb } from '$lib/server/db/test-db';

const APP_KEY = Symbol.for('encore.app');
const NOW = 1_700_000_000_000;

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(1);
	const singers = new SingerRepository(db);
	const presence = new PresenceTracker();
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = {
		db,
		rooms,
		activeRoomId: room.id,
		singers,
		nights: { closedAt: () => null },
		presence,
		state: new AuthoritativeState(),
		settings: new SettingsRepository(db),
		now: () => NOW,
		publish: () => {}
	};
	// Sam's seat is gone: no presence record (the sweep dropped it, or the core restarted).
	const sam = singers.create('Sam', 1, NOW - 60_000, room.id);
	return { room, singers, presence, sam };
}

const cookies = (token: string) => ({ get: () => token });

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

test('a gone seat whose name another guest took since is no one here', () => {
	const { room, singers, presence, sam } = installApp();
	const other = singers.create('sam ', 2, NOW - 1000, room.id);
	presence.connect(other.id, NOW);
	expect(joinedSinger(cookies(sam.sessionToken))).toBeUndefined();
});

test('a gone seat whose name and place are still free comes back, as after a restart', () => {
	const { room, singers, presence, sam } = installApp();
	const other = singers.create('Dana', 2, NOW - 1000, room.id);
	presence.connect(other.id, NOW);
	expect(joinedSinger(cookies(sam.sessionToken))?.id).toBe(sam.id);
});

test('a gone seat is no one here once the room is full without it', () => {
	const prev = process.env.ENCORE_MAX_PHONES;
	process.env.ENCORE_MAX_PHONES = '1';
	try {
		const { room, singers, presence, sam } = installApp();
		const other = singers.create('Dana', 2, NOW - 1000, room.id);
		presence.connect(other.id, NOW);
		expect(joinedSinger(cookies(sam.sessionToken))).toBeUndefined();
	} finally {
		if (prev === undefined) delete process.env.ENCORE_MAX_PHONES;
		else process.env.ENCORE_MAX_PHONES = prev;
	}
});
