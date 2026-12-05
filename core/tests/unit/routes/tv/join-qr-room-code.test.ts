// The TV attract QR must encode THIS room's join code, so a scan lands the phone in this party's G-01 rather than at
// the code boxes. D-33 (ENC-JOIN-090): `/join/{code}`; the old `/?room=CODE` link went with the old join. Drives the
// REAL `load` with a real RoomRepository behind the app singleton.
import { test, expect, afterEach } from 'bun:test';
import { load } from '$routes/tv/+page.server';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { migratedDb } from '$lib/server/db/test-db';

const APP_KEY = Symbol.for('encore.app');

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

test("the join URL (and thus the QR) is the active room's G-01, /join/{code}", async () => {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const active = rooms.ensureActive(1);
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = {
		rooms,
		activeRoomId: active.id,
		settings: new SettingsRepository(db)
	};

	const url = new URL('http://tv.lan:3000/tv');
	const request = new Request(url, { headers: { host: 'tv.lan:3000' } });
	const data = (await load({ url, request, cookies: { set: () => {} } } as never)) as { joinUrl: string };
	expect(data.joinUrl).toBe(`http://tv.lan:3000/join/${active.code}`);
	expect(data.joinUrl).not.toContain('?room=');
});

test('with an mDNS name claimed, the QR keeps the IP and the printed address uses the name (#1781)', async () => {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const active = rooms.ensureActive(1);
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = {
		rooms,
		activeRoomId: active.id,
		settings: new SettingsRepository(db)
	};
	const MDNS = Symbol.for('encore.mdns');
	(globalThis as Record<PropertyKey, unknown>)[MDNS] = { host: 'encore.local', addresses: () => ['192.168.1.20'] };
	try {
		const url = new URL('http://192.168.1.20:3000/tv');
		const request = new Request(url, { headers: { host: '192.168.1.20:3000' } });
		const data = (await load({ url, request, cookies: { set: () => {} } } as never)) as Record<string, string>;
		expect(data.joinUrl).toBe(`http://192.168.1.20:3000/join/${active.code}`);
		expect(data.typedJoinUrl).toBe(`http://encore.local:3000/join/${active.code}`);
	} finally {
		(globalThis as Record<PropertyKey, unknown>)[MDNS] = null;
	}
});
