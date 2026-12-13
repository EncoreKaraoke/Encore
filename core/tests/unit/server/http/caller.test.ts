// #5427: resolveCaller reads the same cookies and rows as the helpers it replaces, field by field and only when a field
// is read, and a stolen or copied cookie fares no better through it than through them. Slice 2 adds the owners the
// withCaller family reads from it (historyOwnerOf, roomCallerOf) and the hook's lazy attachCaller.
import { test, expect, beforeEach, afterEach } from 'bun:test';
import type { Cookies } from '@sveltejs/kit';
import { attachCaller, historyOwnerOf, resolveCaller, roomCallerOf, socketCaller } from '$lib/server/http/caller';
import { hostByTokens } from '$lib/server/host-check';
import { readDevice } from '$lib/server/people/keep';
import { nightEndedFor } from '$lib/server/singers/leave';
import type { EncoreApp } from '$lib/server/app';
import { ADMIN_COOKIE } from '$lib/server/host-key';
import { DEVICE_COOKIE, DEVICE_COOKIE_SECURE, type KeptDevice, type Person } from '$lib/server/people/repository';
import { SESSION_COOKIE, type StoredSinger } from '$lib/server/singers/repository';

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;
const ROOM = 'room-now';

const ana: Person = { id: 'p-ana', displayName: 'Ana', slot: 1 };
const bo: Person = { id: 'p-bo', displayName: 'Bo', slot: 2 };
const singer = (id: string, over: Partial<StoredSinger> = {}) =>
	({ id, roomId: ROOM, personId: null, joinedAt: T0, ...over }) as StoredSinger;

let reads: string[];
let closedAt: Map<string, number>;
const sessions = new Map<string, StoredSinger>([
	['s-ana', singer('ana', { personId: ana.id })],
	['s-cy', singer('cy')],
	['s-old-room', singer('dee', { roomId: 'room-before' })]
]);
const device = (person: Person, token: string, viaGrace = false): KeptDevice => ({
	person,
	deviceId: `d-${token}`,
	token: viaGrace ? `${token}-next` : token,
	viaGrace
});
const devices = new Map<string, KeptDevice>([
	['d-ana', device(ana, 'd-ana')],
	['d-bo', device(bo, 'd-bo')],
	['d-ana-old', device(ana, 'd-ana-old', true)]
]);
/** Bo's login carries the admin flag (proposal 30 v2). */
const admins = new Set([bo.id]);

const app = {
	activeRoomId: ROOM,
	now: () => T0,
	singers: {
		bySessionToken: (t?: string | null) => (reads.push('session'), (t && sessions.get(t)) || null)
	},
	people: {
		byDevice: (t?: string | null) => (reads.push(`device:${t}`), (t && devices.get(t)) || null),
		loginOf: (id: string) => ({ admin: admins.has(id) })
	},
	hostKey: { isHost: (t?: string | null) => (reads.push('key'), t === 'live-key') },
	nights: { closedAt: (roomId: string) => closedAt.get(roomId) ?? null }
} as unknown as EncoreApp;

beforeEach(() => {
	reads = [];
	closedAt = new Map();
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
});
afterEach(() => delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY]);

type Jar = Pick<Cookies, 'get' | 'set'>;
type Req = { request: Request; url: URL };

/** The cookie readers the caller replaced (#5427), as they were, so each field stays pinned to the rule it took over:
 *  host-gate's joinedSinger, isHost and adminVia, keep's keptCaller, and the nights' historyOwner and roomCaller. */
const before = {
	joinedSinger(cookies: Jar) {
		const me = app.singers.bySessionToken(cookies.get(SESSION_COOKIE));
		return me && me.roomId === app.activeRoomId && !nightEndedFor(app, me) ? me : undefined;
	},
	isHost: (cookies: Jar) =>
		hostByTokens(app, cookies.get(ADMIN_COOKIE), cookies.get(DEVICE_COOKIE_SECURE) ?? cookies.get(DEVICE_COOKIE)),
	adminVia(cookies: Jar): 'key' | 'login' | null {
		if (app.hostKey.isHost(cookies.get(ADMIN_COOKIE), app.now())) return 'key';
		return before.isHost(cookies) ? 'login' : null;
	},
	keptCaller(cookies: Jar, req: Req) {
		const me = app.singers.bySessionToken(cookies.get(SESSION_COOKIE));
		const device = readDevice(app, cookies, req);
		return me && device && me.personId === device.person.id ? { me, device } : null;
	},
	historyOwner(cookies: Jar, req: Req) {
		const me = app.singers.bySessionToken(cookies.get(SESSION_COOKIE));
		if (!me) return null;
		const personId = me.personId ? (before.keptCaller(cookies, req)?.device.person.id ?? null) : null;
		return { me, owner: { singerId: me.id, personId } };
	},
	roomCaller(cookies: Jar, req: Req) {
		const c = before.historyOwner(cookies, req);
		return c && c.me.roomId === app.activeRoomId && !nightEndedFor(app, c.me) ? c : null;
	}
};

/** A plain-http phone (so its device cookie is `encore_device`), with these cookies, recording what is set. */
function requestWith(jar: Record<string, string>) {
	const url = new URL('http://192.168.1.20:3000/api/me');
	const set: string[] = [];
	const cookies = { get: (n: string) => jar[n], set: (n: string, v: string) => void set.push(`${n}=${v}`) };
	return { req: { cookies: cookies as never, request: new Request(url), url }, set };
}

test('nothing is looked up until a field is read, and each field once', () => {
	const { req } = requestWith({ [SESSION_COOKIE]: 's-ana', [DEVICE_COOKIE]: 'd-ana' });
	const caller = resolveCaller(app, req);
	expect(reads).toEqual([]);
	expect(caller.isAdmin).toBe(false);
	// The admin check reads the key and the device, never the session.
	expect(reads).toEqual(['key', 'device:d-ana']);
	reads = [];
	expect(caller.singer?.id).toBe('ana');
	expect(caller.session?.id).toBe('ana');
	expect(caller.isAdmin).toBe(false);
	expect(reads).toEqual(['session']);
});

test('no cookies is no one', () => {
	const { req } = requestWith({});
	const c = resolveCaller(app, req);
	expect([c.session, c.singer, c.device, c.person]).toEqual([undefined, undefined, undefined, undefined]);
	expect([c.nightEnded, c.isAdmin, c.adminVia]).toEqual([false, false, null]);
});

test('a session from another room is a session but not a singer here', () => {
	const c = resolveCaller(app, requestWith({ [SESSION_COOKIE]: 's-old-room' }).req);
	expect(c.session?.id).toBe('dee');
	expect(c.singer).toBeUndefined();
});

test('a seat from before the room’s last End the night is nightEnded and not a singer (#4740)', () => {
	closedAt.set(ROOM, T0 + 1);
	const c = resolveCaller(app, requestWith({ [SESSION_COOKIE]: 's-ana' }).req);
	expect(c.session?.id).toBe('ana');
	expect(c.nightEnded).toBe(true);
	expect(c.singer).toBeUndefined();
	// Joined after the close: tonight's singer again.
	closedAt.set(ROOM, T0 - 1);
	expect(resolveCaller(app, requestWith({ [SESSION_COOKIE]: 's-ana' }).req).singer?.id).toBe('ana');
});

test('the person needs the session AND this phone’s device naming that same person (#1232)', () => {
	const kept = resolveCaller(app, requestWith({ [SESSION_COOKIE]: 's-ana', [DEVICE_COOKIE]: 'd-ana' }).req);
	expect(kept.person).toEqual(ana);
	// A copied session cookie without the device is not the person.
	expect(resolveCaller(app, requestWith({ [SESSION_COOKIE]: 's-ana' }).req).person).toBeUndefined();
	// Nor with someone else's device.
	expect(
		resolveCaller(app, requestWith({ [SESSION_COOKIE]: 's-ana', [DEVICE_COOKIE]: 'd-bo' }).req).person
	).toBeUndefined();
	// Nor a device alone, nor a singer never kept.
	expect(resolveCaller(app, requestWith({ [DEVICE_COOKIE]: 'd-ana' }).req).person).toBeUndefined();
	expect(
		resolveCaller(app, requestWith({ [SESSION_COOKIE]: 's-cy', [DEVICE_COOKIE]: 'd-ana' }).req).person
	).toBeUndefined();
});

test('on plain http the device is read from encore_device only, and a grace use is sent the current token', () => {
	expect(resolveCaller(app, requestWith({ [DEVICE_COOKIE_SECURE]: 'd-ana' }).req).device).toBeUndefined();
	const { req, set } = requestWith({ [DEVICE_COOKIE]: 'd-ana-old' });
	expect(resolveCaller(app, req).device?.token).toBe('d-ana-old-next');
	expect(set).toEqual([`${DEVICE_COOKIE}=d-ana-old-next`]);
});

test('an admin is the live key or a device kept by an admin login; anyone else is not', () => {
	const key = resolveCaller(app, requestWith({ [ADMIN_COOKIE]: 'live-key' }).req);
	expect([key.isAdmin, key.adminVia]).toEqual([true, 'key']);
	// Either device cookie name counts, as isHost reads it.
	const login = resolveCaller(app, requestWith({ [DEVICE_COOKIE_SECURE]: 'd-bo' }).req);
	expect([login.isAdmin, login.adminVia]).toEqual([true, 'login']);
	const others: Record<string, string>[] = [
		{ [ADMIN_COOKIE]: 'stale-key' },
		{ [DEVICE_COOKIE]: 'd-ana' },
		{ [SESSION_COOKIE]: 's-ana' }
	];
	for (const jar of others) {
		const c = resolveCaller(app, requestWith(jar).req);
		expect([c.isAdmin, c.adminVia]).toEqual([false, null]);
	}
});

test('every field agrees with the helper it replaces, for every mix of these cookies', () => {
	const values = {
		[SESSION_COOKIE]: [undefined, 's-ana', 's-cy', 's-old-room', 's-planted'],
		[DEVICE_COOKIE]: [undefined, 'd-ana', 'd-bo', 'd-planted'],
		[DEVICE_COOKIE_SECURE]: [undefined, 'd-bo'],
		[ADMIN_COOKIE]: [undefined, 'live-key', 'stale-key']
	};
	let jars: Record<string, string>[] = [{}];
	for (const [name, options] of Object.entries(values))
		jars = jars.flatMap((jar) => options.map((v) => (v === undefined ? jar : { ...jar, [name]: v })));
	expect(jars.length).toBe(120);
	for (const jar of jars) {
		const { req } = requestWith(jar);
		const c = resolveCaller(app, requestWith(jar).req);
		expect(c.singer).toEqual(before.joinedSinger(req.cookies));
		expect(c.person).toEqual(before.keptCaller(req.cookies, req)?.device.person);
		expect(c.isAdmin).toBe(before.isHost(req.cookies));
		expect(c.adminVia).toBe(before.adminVia(req.cookies));
		// Slice 2: the withCaller family's owners, against the cookie readers they replaced there.
		expect(historyOwnerOf(c)).toEqual(before.historyOwner(req.cookies, req));
		expect(roomCallerOf(c)).toEqual(before.roomCaller(req.cookies, req));
	}
});

test('attachCaller resolves nothing until locals.caller is read, then the same caller for the whole request', () => {
	const { req } = requestWith({ [SESSION_COOKIE]: 's-ana', [DEVICE_COOKIE]: 'd-ana' });
	const event = { ...req, locals: {} as App.Locals };
	attachCaller(event);
	expect(reads).toEqual([]);
	expect(event.locals.caller.singer?.id).toBe('ana');
	expect(event.locals.caller).toBe(event.locals.caller);
	expect(event.locals.caller.session?.id).toBe('ana');
	expect(reads).toEqual(['session']);
});

test('the owner names the person only for a kept singer whose phone proves it; a room caller is tonight’s singer', () => {
	const owner = (jar: Record<string, string>) => historyOwnerOf(resolveCaller(app, requestWith(jar).req))?.owner;
	expect(owner({ [SESSION_COOKIE]: 's-ana', [DEVICE_COOKIE]: 'd-ana' })).toEqual({ singerId: 'ana', personId: ana.id });
	// A copied session cookie is the singer alone, never the person.
	expect(owner({ [SESSION_COOKIE]: 's-ana' })).toEqual({ singerId: 'ana', personId: null });
	expect(owner({ [DEVICE_COOKIE]: 'd-ana' })).toBeUndefined();
	// A singer never kept reads no device at all.
	reads = [];
	expect(owner({ [SESSION_COOKIE]: 's-cy', [DEVICE_COOKIE]: 'd-ana' })).toEqual({ singerId: 'cy', personId: null });
	expect(reads).toEqual(['session']);
	// Another room's session owns its history but is no one in this room.
	const old = resolveCaller(app, requestWith({ [SESSION_COOKIE]: 's-old-room' }).req);
	expect(historyOwnerOf(old)?.me.id).toBe('dee');
	expect(roomCallerOf(old)).toBeNull();
});

test('the socket upgrade reads its singer by the same rule, and sees no device or admin cookie (API-07)', () => {
	const url = new URL('http://192.168.1.20:3000/ws?role=phone');
	const upgrade = (cookie: string) => socketCaller(app, new Request(url, { headers: { cookie } }), url);
	const ana = upgrade(`${SESSION_COOKIE}=s-ana; ${DEVICE_COOKIE}=d-ana; ${ADMIN_COOKIE}=live-key`);
	expect(ana.sessionToken).toBe('s-ana');
	expect(ana.caller.session?.id).toBe('ana');
	expect(ana.caller.singer?.id).toBe('ana');
	expect([ana.caller.device, ana.caller.person, ana.caller.adminVia]).toEqual([undefined, undefined, null]);
	expect(reads.some((r) => r.startsWith('device:d-'))).toBe(false);
	// A seat from before the last End the night is the session still, and not tonight's singer, as on HTTP.
	closedAt.set(ROOM, T0 + 1);
	expect(upgrade(`${SESSION_COOKIE}=s-ana`).caller.singer).toBeUndefined();
	expect(upgrade(`${SESSION_COOKIE}=s-ana`).caller.nightEnded).toBe(true);
	expect(upgrade('').caller.session).toBeUndefined();
});

test('sessionCookie says a session cookie came, even one that names no singer any more (Leave’s 401 is for none)', () => {
	const came = (jar: Record<string, string>) => resolveCaller(app, requestWith(jar).req).sessionCookie;
	expect([came({}), came({ [SESSION_COOKIE]: '' }), came({ [SESSION_COOKIE]: 's-gone' })]).toEqual([
		false,
		false,
		true
	]);
	expect(reads).toEqual([]);
});
