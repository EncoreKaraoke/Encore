// ENC-GATE-6 (#2162): every room control refuses with `locked` over the API when the host locks it. D-02's one
// server check (`roomGate`, for HTTP and WS alike) and its HTTP refusal, for each of the nine controls in turn.
import { test, expect } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { RoomRepository } from '$lib/server/rooms/repository';
import { roomGate, roomGateRefusal } from '$lib/server/rooms/room-gate';
import { ROOM_CONTROLS } from '$lib/contract';

const T0 = 1_700_000_000_000;

function room() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const app = { rooms, activeRoomId: rooms.create(T0).id, now: () => T0 };
	seedRows(db, { participants: ['host'], room: app.activeRoomId });
	rooms.takeHost(app.activeRoomId, 'host', T0);
	return { app, rooms };
}

test.each([...ROOM_CONTROLS])(
	'%s locked alone: a guest is refused 403 locked naming the host; nothing else is',
	async (control) => {
		const { app, rooms } = room();
		rooms.setHostLocks(app.activeRoomId, [control]);
		const gate = roomGate(app, 'guest', control);
		expect(gate).toMatchObject({ ok: false, code: 'locked' });
		if (gate.ok) return;
		const res = roomGateRefusal(gate);
		expect(res.status).toBe(403);
		expect(await res.json()).toEqual({ ok: false, code: 'locked', retryable: false, detail: { host: 'host' } });
		// The host keeps it; the other eight stay open to the guest.
		expect(roomGate(app, 'host', control)).toEqual({ ok: true });
		for (const other of ROOM_CONTROLS.filter((c) => c !== control))
			expect(roomGate(app, 'guest', other)).toEqual({ ok: true });
	}
);

test('Lock everything: all nine refuse a guest with locked; not joined is 401 not_joined, never locked', () => {
	const { app, rooms } = room();
	rooms.setHostLocks(app.activeRoomId, [], { all: true });
	for (const c of ROOM_CONTROLS) expect(roomGate(app, 'guest', c)).toMatchObject({ ok: false, code: 'locked' });
	const gate = roomGate(app, undefined, 'skip');
	expect(gate).toEqual({ ok: false, code: 'not_joined' });
	if (!gate.ok) expect(roomGateRefusal(gate).status).toBe(401);
});
