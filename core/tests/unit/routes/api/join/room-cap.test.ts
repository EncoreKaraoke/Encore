// ENC-API-056 (D-18): the party is full. At the cap a new phone gets 409 room_full with the cap; a kept person
// coming back gets in; ENCORE_MAX_PHONES overrides the setting and 0 means no cap.
import { test, expect, afterEach } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { routeEvent } from '../../../server/http/route-event';
import { POST } from '$routes/api/join/+server';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SingerRepository } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { AuthoritativeState } from '$lib/server/state/store';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { migratedDb } from '$lib/server/db/test-db';
import { GET as previewGET } from '$routes/api/join/[code]/+server';
import { doJoin, NameTooLongError, phoneCap, RoomFullError, roomFull } from '$lib/server/singers/join';
import { NAME_MAX } from '$lib/contract/join';

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;
const ENV = process.env.ENCORE_MAX_PHONES;

function installApp(maxPhones: number) {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	const settings = new SettingsRepository(db);
	settings.setGlobal({ maxPhones });
	const app = {
		db,
		rooms,
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		presence: new PresenceTracker(),
		nights: { closedAt: () => null },
		state: new AuthoritativeState(),
		settings,
		outbox: quietOutbox(),
		now: () => T0,
		publish: () => {}
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return app;
}

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
	if (ENV === undefined) delete process.env.ENCORE_MAX_PHONES;
	else process.env.ENCORE_MAX_PHONES = ENV;
});

let op = 0;
/** A first-time D-33 join as `name`, into the active room. */
function post({ displayName }: { displayName: string }) {
	const app = (globalThis as Record<PropertyKey, unknown>)[APP_KEY] as ReturnType<typeof installApp>;
	const code = app.rooms.byId(app.activeRoomId)!.code;
	const url = new URL('http://x/api/join');
	const request = new Request(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', host: 'x' },
		body: JSON.stringify({ code, opId: `cap-${++op}`, name: displayName, slot: 1 })
	});
	const cookies = { get: () => undefined, set: () => {}, delete: () => {} };
	return POST(routeEvent({ request, cookies, url, getClientAddress: () => `10.2.0.${op}` }) as never);
}

test('D-18: at the cap a new phone gets 409 room_full with the cap; below it, a phone gets in', async () => {
	delete process.env.ENCORE_MAX_PHONES;
	installApp(4);
	for (const name of ['Ana', 'Ben', 'Cy', 'Dee']) expect((await post({ displayName: name })).status).toBe(200);
	const full = await post({ displayName: 'Eve' });
	expect(full.status).toBe(409);
	expect(await full.json()).toEqual({
		ok: false,
		code: 'room_full',
		retryable: true,
		detail: { cap: '4' }
	});
});

test('D-18: a kept person coming back to a seat they hold gets in at the cap', () => {
	delete process.env.ENCORE_MAX_PHONES;
	const app = installApp(4);
	const { person } = app.people.create('Jo', 1, T0);
	doJoin(app as never, { displayName: 'Jo', personId: person.id });
	for (const name of ['Ana', 'Ben', 'Cy']) doJoin(app as never, { displayName: name });
	expect(() => doJoin(app as never, { displayName: 'Eve' })).toThrow(RoomFullError);
	expect(doJoin(app as never, { displayName: 'Jo', personId: person.id }).singer.displayName).toBe('Jo');
});

test('D-18: a kept person with no seat in this room gets room_full at the cap', () => {
	delete process.env.ENCORE_MAX_PHONES;
	const app = installApp(4);
	const { person } = app.people.create('Kim', 2, T0);
	for (const name of ['Ana', 'Ben', 'Cy', 'Dee']) doJoin(app as never, { displayName: name });
	expect(() => doJoin(app as never, { displayName: 'Kim', personId: person.id })).toThrow(RoomFullError);
});

test('D-18: a spot opens when someone leaves', () => {
	delete process.env.ENCORE_MAX_PHONES;
	const app = installApp(4);
	const joined = ['Ana', 'Ben', 'Cy', 'Dee'].map((n) => doJoin(app as never, { displayName: n }).singer);
	expect(() => doJoin(app as never, { displayName: 'Eve' })).toThrow(RoomFullError);
	app.presence.forget(joined[0]!.id);
	expect(doJoin(app as never, { displayName: 'Eve' }).singer.displayName).toBe('Eve');
});

test('D-18: ENCORE_MAX_PHONES overrides the setting, and 0 means no cap', async () => {
	const app = installApp(4);
	process.env.ENCORE_MAX_PHONES = '0';
	expect(phoneCap(app as never)).toBe(0);
	for (const name of ['Ana', 'Ben', 'Cy', 'Dee', 'Eve', 'Fay'])
		expect((await post({ displayName: name })).status).toBe(200);
	process.env.ENCORE_MAX_PHONES = '6';
	expect(phoneCap(app as never)).toBe(6);
	expect((await post({ displayName: 'Gus' })).status).toBe(409);
});

test('D-18: the setting defaults to 20 and holds 0 or 4..40', () => {
	delete process.env.ENCORE_MAX_PHONES;
	const app = installApp(20);
	expect(phoneCap(app as never)).toBe(20);
	for (const [asked, kept] of [
		[0, 0],
		[4, 4],
		[40, 40],
		[3, 40],
		[41, 40],
		[5.5, 40]
	] as const) {
		app.settings.setGlobal({ maxPhones: asked });
		expect(app.settings.getGlobal().maxPhones, String(asked)).toBe(kept);
	}
});

test('D-18, D-33: the room preview says full and the cap, as a join would answer this phone', async () => {
	delete process.env.ENCORE_MAX_PHONES;
	const app = installApp(4);
	const code = app.rooms.byId(app.activeRoomId)!.code;
	const preview = async () => {
		const url = new URL(`http://x/api/join/${code}`);
		const cookies = { get: () => undefined };
		const res = await previewGET(
			routeEvent({
				url,
				params: { code },
				cookies,
				request: new Request(url),
				getClientAddress: () => '10.0.0.1'
			}) as never
		);
		return ((await res.json()) as { data: unknown }).data;
	};
	const { person } = app.people.create('Jo', 1, T0);
	doJoin(app as never, { displayName: 'Jo', personId: person.id });
	for (const name of ['Ana', 'Ben']) doJoin(app as never, { displayName: name });
	expect(await preview()).toMatchObject({ full: false, cap: 4 });
	doJoin(app as never, { displayName: 'Cy' });
	expect(await preview()).toMatchObject({ full: true, cap: 4 });
	// Jo still holds a seat, so Jo's phone is not shown the full room.
	expect(roomFull(app as never, app.activeRoomId, person.id)).toEqual({ full: false, cap: 4 });
	process.env.ENCORE_MAX_PHONES = '0';
	expect(await preview()).toMatchObject({ full: false, cap: 0 });
});

test('D-34 (#2456 review): a new name is held to NAME_MAX on the server, in the route and in doJoin itself', async () => {
	const app = installApp(10);
	expect((await post({ displayName: 'x'.repeat(NAME_MAX) })).status).toBe(200);
	const long = await post({ displayName: 'y'.repeat(NAME_MAX + 1) });
	expect(long.status).toBe(400);
	expect(await long.json()).toMatchObject({ ok: false, code: 'bad_request' });
	// The shared join refuses it too, so no caller of doJoin can mint a singer the rename would refuse.
	expect(() => doJoin(app as never, { displayName: 'z'.repeat(NAME_MAX + 1) })).toThrow(NameTooLongError);
	// A returning person keeps the name they already have.
	const kept = 'w'.repeat(NAME_MAX + 4);
	const { person } = app.people.create(kept, 3, T0);
	expect(doJoin(app as never, { displayName: kept, personId: person.id }).singer.displayName).toBe(kept);
});
