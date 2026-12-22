// D-30 PUT /api/admin/session/login { use } (was PUT /api/account/admin): the admin key's holder lets their own login
// open Admin. Only the key turns it on; only an admin turns it off; only ever your own account.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { DEVICE_COOKIE, DEVICE_COOKIE_SECURE, PeopleRepository } from '$lib/server/people/repository';
import { SingerRepository } from '$lib/server/singers/repository';
import { PUT as putAdmin } from '$routes/api/admin/session/login/+server';
import { routeEvent } from '../../../server/http/route-event';

/** The admin check every HTTP admin gate runs: the hook's `locals.caller.isAdmin` for these cookies. */
const isHost = (cookies: { get: (n: string) => string | undefined }) => routeEvent({ cookies }).locals.caller.isAdmin;

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;

function installApp() {
	const db = migratedDb();
	const app = {
		db,
		people: new PeopleRepository(db),
		singers: new SingerRepository(db),
		hostKey: new HostKey(new KeySessions(db), 'correct-horse-battery-staple-admin-flag'),
		now: () => T0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return app;
}
type App = ReturnType<typeof installApp>;

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

const jar = (values: Record<string, string>) => ({
	get: (n: string) => values[n],
	set: () => {},
	delete: () => {}
});

/** A kept phone with a login; `key` adds the admin key's session cookie to the same phone. */
function loggedIn(app: App, name: string, key = false) {
	const { person, token } = app.people.create(name, 1, T0);
	app.people.setLogin(person.id, name.toLowerCase(), '$argon2id$stub', T0);
	const values: Record<string, string> = { [DEVICE_COOKIE]: token };
	if (key) values[ADMIN_COOKIE] = app.hostKey.open(T0);
	return { person, token, cookies: jar(values) };
}

const put = (cookies: ReturnType<typeof jar>, use: unknown) =>
	putAdmin(
		routeEvent({
			cookies,
			request: new Request('http://192.168.1.20:3000/api/admin/session/login', {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ use })
			}),
			url: new URL('http://192.168.1.20:3000/api/admin/session/login')
		}) as never
	);

test('a new login is not an admin, and its phone is not the host', () => {
	const app = installApp();
	const theo = loggedIn(app, 'Theo');
	expect(app.people.loginOf(theo.person.id)?.admin).toBe(false);
	expect(isHost(theo.cookies)).toBe(false);
});

test('the key holder turns it on for their own login; then that phone is the host without the key', async () => {
	const app = installApp();
	const owner = loggedIn(app, 'Owner', true);
	expect((await put(owner.cookies, true)).status).toBe(200);
	expect(app.people.loginOf(owner.person.id)?.admin).toBe(true);
	// The same phone with the key's session gone: the device cookie alone, over plain HTTP and over HTTPS.
	expect(isHost(jar({ [DEVICE_COOKIE]: owner.token }))).toBe(true);
	expect(isHost(jar({ [DEVICE_COOKIE_SECURE]: owner.token }))).toBe(true);
});

test('without the key it can not be turned on, and with no login there is nothing to turn on', async () => {
	const app = installApp();
	const theo = loggedIn(app, 'Theo');
	// Not an admin at all: the /api/admin/* 401.
	expect((await put(theo.cookies, true)).status).toBe(401);
	expect(app.people.loginOf(theo.person.id)?.admin).toBe(false);
	const { token } = app.people.create('Maya', 2, T0);
	const keyOnly = jar({ [DEVICE_COOKIE]: token, [ADMIN_COOKIE]: app.hostKey.open(T0) });
	expect((await put(keyOnly, true)).status).toBe(409);
	expect((await put(jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) }), true)).status).toBe(409);
	expect((await put(keyOnly, 'yes')).status).toBe(400);
});

test('turning it on signs out the person’s other phones, so a phone kept before is not the host', async () => {
	const app = installApp();
	const owner = loggedIn(app, 'Owner', true);
	const older = app.people.addDevice(owner.person.id, T0);
	expect((await put(owner.cookies, true)).status).toBe(200);
	expect(isHost(jar({ [DEVICE_COOKIE]: older }))).toBe(false);
	expect(app.people.devicesOf(owner.person.id)).toHaveLength(1);
});

test('it only ever changes the caller’s own login', async () => {
	const app = installApp();
	const theo = loggedIn(app, 'Theo');
	const owner = loggedIn(app, 'Owner', true);
	expect((await put(owner.cookies, true)).status).toBe(200);
	expect(app.people.loginOf(theo.person.id)?.admin).toBe(false);
	expect(isHost(theo.cookies)).toBe(false);
});

test('the admin turns it off, and then the phone is not the host', async () => {
	const app = installApp();
	const owner = loggedIn(app, 'Owner', true);
	await put(owner.cookies, true);
	const deviceOnly = jar({ [DEVICE_COOKIE]: owner.token });
	// An admin by login alone may not turn it on: only the key's own session does.
	const refused = await put(deviceOnly, true);
	expect(refused.status).toBe(403);
	// It says so, as the other key-only acts do (#5036).
	expect(await refused.json()).toMatchObject({ code: 'forbidden', detail: { need: 'key' } });
	const off = await put(deviceOnly, false);
	expect(off.status).toBe(200);
	expect(await off.json()).toEqual({ ok: true, data: { use: false } });
	expect(isHost(deviceOnly)).toBe(false);
	expect((await put(deviceOnly, false)).status).toBe(401);
});

test('a stale or planted device token is not the host', async () => {
	const app = installApp();
	const owner = loggedIn(app, 'Owner', true);
	await put(owner.cookies, true);
	expect(isHost(jar({ [DEVICE_COOKIE]: 'not-a-device-token-at-all-0000000000000' }))).toBe(false);
	// The account deleted on the server: the cookie on the phone no longer matches a device.
	app.people.delete(owner.person.id);
	expect(isHost(jar({ [DEVICE_COOKIE]: owner.token }))).toBe(false);
});
