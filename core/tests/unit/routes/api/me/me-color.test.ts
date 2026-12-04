// PATCH /api/me resolves a colour slot the way a join does (D-27): a requested slot is kept even when someone
// holds it, and with no usable slot the server suggests the room's lowest free one. Drives the REAL handler, as
// me-room-strip does.
import { test, expect, afterEach } from 'bun:test';
import { PATCH } from '$routes/api/me/+server';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SingerRepository } from '$lib/server/singers/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { AuthoritativeState } from '$lib/server/state/store';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { migratedDb } from '$lib/server/db/test-db';
import { suggestSlot } from '$lib/server/singers/join';
import { slotOfLegacyColor } from '$lib/ws/legacy-adapter';
import type { ServerEvent, Slot } from '$lib/contract';

const APP_KEY = Symbol.for('encore.app');
const NOW = 1_700_000_000_000;

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

/** Maya holds slot 1 and Sam holds slot 5; both are connected, so both are in the room. */
function room() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const active = rooms.ensureActive(1);
	const singers = new SingerRepository(db);
	const presence = new PresenceTracker();
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = {
		db,
		rooms,
		activeRoomId: active.id,
		singers,
		presence,
		state: new AuthoritativeState(),
		settings: new SettingsRepository(db),
		now: () => NOW,
		publish: (_e: ServerEvent) => {}
	};
	const maya = singers.create('Maya', 1, NOW, active.id);
	const sam = singers.create('Sam', 5, NOW, active.id);
	presence.connect(maya.id);
	presence.connect(sam.id);
	return { maya, sam };
}

function patchMe(token: string, body: unknown) {
	const url = new URL('http://x/api/me');
	const request = new Request(url, {
		method: 'PATCH',
		headers: { 'content-type': 'application/json', host: 'x' },
		body: JSON.stringify(body)
	});
	return PATCH({ request, cookies: { get: () => token, set: () => {}, delete: () => {} }, url } as never);
}

async function patchSlot(token: string, body: unknown): Promise<Slot> {
	const res = await patchMe(token, body);
	expect(res.status).toBe(200);
	return ((await res.json()) as { singer: { slot: Slot } }).singer.slot;
}

test("an unusable colour on a profile edit ('#nonsense') gets the room's suggested slot, the lowest free one", async () => {
	const { maya, sam } = room();
	const got = await patchSlot(sam.sessionToken, { color: '#nonsense' });
	// Sam's own slot is not "held" against him: only Maya's is, so the lowest free slot is 2, not his 5.
	expect(got).toBe(suggestSlot([maya.slot]));
	expect(got).toBe(2);
});

test('a legacy hex colour on a profile edit is mapped to its slot (shim)', async () => {
	const { sam } = room();
	expect(await patchSlot(sam.sessionToken, { color: '#000000' })).toBe(slotOfLegacyColor('#000000'));
});

test('a requested slot on a profile edit is kept as asked, even one someone holds', async () => {
	const { maya, sam } = room();
	expect(await patchSlot(sam.sessionToken, { slot: maya.slot })).toBe(maya.slot);
});

test('a slot outside 1-10 is refused', async () => {
	const { sam } = room();
	for (const slot of [0, 11, 2.5, '3']) expect((await patchMe(sam.sessionToken, { slot })).status).toBe(400);
});
