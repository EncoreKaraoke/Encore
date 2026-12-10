// #5300: a `gone` seat gave its name and its place back. Once a join takes either, the seat's old session must end,
// or its phone comes back beside the new guest: two people of one name, or more phones than the cap.
//
// BASE-RED: on origin/main Sam's session still resolves in the first and third cases.
import { test, expect, afterEach } from 'bun:test';
import { doJoin } from '$lib/server/singers/join';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SingerRepository } from '$lib/server/singers/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { AuthoritativeState } from '$lib/server/state/store';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { migratedDb } from '$lib/server/db/test-db';
import type { EncoreApp } from '$lib/server/app';

const NOW = 1_700_000_000_000;

function harness() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(1);
	const singers = new SingerRepository(db);
	const app = {
		db,
		rooms,
		activeRoomId: room.id,
		singers,
		nights: { closedAt: () => null },
		presence: new PresenceTracker(),
		state: new AuthoritativeState(),
		settings: new SettingsRepository(db),
		now: () => NOW,
		publish: () => {}
	} as unknown as EncoreApp;
	// Sam's seat is gone: no presence record (the sweep dropped it, or the core restarted).
	const sam = singers.create('Sam', 1, NOW - 60_000, room.id);
	return { app, sam };
}

afterEach(() => {
	delete process.env.ENCORE_MAX_PHONES;
});

test('a join that takes a gone seat’s name ends that seat’s session', () => {
	const { app, sam } = harness();
	doJoin(app, { displayName: 'sam ', slot: 2 });
	expect(app.singers.bySessionToken(sam.sessionToken)).toBeNull();
});

test('a gone seat whose name and place are still free keeps its session, as after a restart', () => {
	const { app, sam } = harness();
	doJoin(app, { displayName: 'Dana', slot: 2 });
	expect(app.singers.bySessionToken(sam.sessionToken)?.id).toBe(sam.id);
});

test('a join that takes the room’s last place ends every gone seat’s session', () => {
	process.env.ENCORE_MAX_PHONES = '2';
	const { app, sam } = harness();
	const maya = doJoin(app, { displayName: 'Maya', slot: 3 }).singer;
	app.presence.connect(maya.id);
	expect(app.singers.bySessionToken(sam.sessionToken)?.id).toBe(sam.id);
	doJoin(app, { displayName: 'Dana', slot: 2 });
	expect(app.singers.bySessionToken(sam.sessionToken)).toBeNull();
});
