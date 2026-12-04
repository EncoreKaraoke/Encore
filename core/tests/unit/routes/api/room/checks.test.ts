// ENC-API-050 (03 D-13): the setup checks' routes. Anyone joined reads and runs them under every lock; a guest never
// sees the admin's details; hiding a box check for the room is the host's or an admin's (DL-BLD-55), a hard check
// nobody's; the admin's un-hide answers a signed restore that puts the original who and when back.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { RoomChecks } from '$lib/server/checks/service';
import { createSigner } from '$lib/server/signed-token';
import type { CheckFacts } from '$lib/server/checks/build';
import type { RoomNotice } from '$lib/contract/socket';
import type { Check } from '$lib/contract';
import { GET as list } from '$routes/api/room/checks/+server';
import { POST as recheck } from '$routes/api/room/checks/[id]/recheck/+server';
import { PUT as hide } from '$routes/api/room/checks/[id]/hidden/+server';
import { POST as soundTest } from '$routes/api/room/checks/sound/test/+server';
import { POST as soundHeard } from '$routes/api/room/checks/sound/heard/+server';
import { PUT as adminHide } from '$routes/api/admin/box-warnings/[id]/hidden/+server';
import { POST as ask } from '$routes/api/room/checks/[id]/ask/+server';
import { POST as seenPost, DELETE as seenDelete } from '$routes/api/admin/needs-you/[id]/seen/+server';

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;

/** A box with a TV, one karaoke maker, plenty of room and a song played tonight: every check ready. */
const allReady = (): Omit<CheckFacts, 'sound' | 'recheckAt' | 'now'> => ({
	tvName: 'Living room TV',
	tvAudio: 'ok',
	joinAddress: '192.168.1.20:3000',
	joinHttps: false,
	workers: [{ capabilities: ['fetch:ytdlp'], device: 'cuda', notes: [] }],
	canMake: true,
	typicalMinutes: 2,
	space: { freeBytes: 22.8e9, songs: 400 },
	lastPlayed: { title: 'Valerie' }
});

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const facts = allReady();
	const changes: RoomNotice[][] = [];
	const chimes: string[] = [];
	let chime: 'ok' | 'no-tv' | 'mid-song' = 'ok';
	let rechecks = 0;
	const app = {
		db,
		rooms,
		activeRoomId: rooms.create(T0).id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		hostKey: new HostKey(db, 'correct-horse-battery-staple-host'),
		signer: createSigner(undefined, (): number => app.clock),
		checks: new RoomChecks(db, async (a, sound, recheckAt): Promise<CheckFacts> => ({
			...facts,
			sound,
			recheckAt,
			now: a.now()
		})),
		screens: {
			chime: () => {
				chimes.push(chime);
				return chime;
			}
		},
		workerHub: { recheck: () => ++rechecks },
		roomChanged: (...n: RoomNotice[]) => void changes.push(n),
		clock: T0,
		now: (): number => app.clock
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return {
		app,
		facts,
		changes,
		chimes,
		setChime: (c: typeof chime) => (chime = c),
		rechecks: () => rechecks
	};
}
type App = ReturnType<typeof installApp>['app'];

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

const jar = (values: Record<string, string>) => ({ get: (n: string) => values[n], set: () => {}, delete: () => {} });

function joined(app: App, name: string) {
	const s = app.singers.create(name, 1, T0, app.activeRoomId);
	return { id: s.id, token: s.sessionToken, cookies: jar({ [SESSION_COOKIE]: s.sessionToken }) };
}
/** A joined phone that also holds an admin session. */
const withAdmin = (app: App, token: string) => jar({ [SESSION_COOKIE]: token, [ADMIN_COOKIE]: app.hostKey.open(T0) });
const adminOf = (app: App) => jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) });

const ev = (cookies: unknown, method: string, params: Record<string, string> = {}, body?: unknown) =>
	({
		cookies,
		params,
		request: new Request('http://192.168.1.20:3000/api/room/checks', {
			method,
			headers: body === undefined ? {} : { 'content-type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body)
		})
	}) as never;

type Json = { ok: boolean; code?: string; retryable?: boolean; detail?: Record<string, string>; data?: any };
const body = async (r: Response) => (await r.json()) as Json;
const byId = (checks: Check[]) => new Map(checks.map((c) => [c.id, c]));
const checksOf = async (cookies: unknown) => (await body(await list(ev(cookies, 'GET')))).data as Check[];
const putHidden = (cookies: unknown, id: string, hidden: unknown) => hide(ev(cookies, 'PUT', { id }, { hidden }));

test('not_joined 401 on every room check route without a session, or with a forged one', async () => {
	installApp();
	for (const cookies of [jar({}), jar({ [SESSION_COOKIE]: 'forged' })])
		for (const res of [
			await list(ev(cookies, 'GET')),
			await recheck(ev(cookies, 'POST', { id: 'tv' })),
			await putHidden(cookies, 'sound', true),
			await soundTest(ev(cookies, 'POST')),
			await soundHeard(ev(cookies, 'POST', {}, { heard: true }))
		]) {
			expect(res.status).toBe(401);
			expect(await body(res)).toEqual({ ok: false, code: 'not_joined', retryable: false });
		}
});

test("D-13: the seven checks in order, and a guest's have no admin-only details while the admin's do", async () => {
	const { app, facts } = installApp();
	facts.joinHttps = false;
	const guest = joined(app, 'Ana');
	const mine = await checksOf(guest.cookies);
	expect(mine.map((c) => c.id)).toEqual(['tv', 'sound', 'join', 'make', 'space', 'screens', 'test']);
	expect(mine.every((c) => !('details' in c))).toBe(true);
	const admins = byId(await checksOf(adminOf(app)));
	expect(admins.get('make')?.details).toContain('cuda');
	expect(admins.get('join')?.details).toContain('plain http');
	// The guest's copy is the admin's with the details taken away, nothing else.
	expect(mine).toEqual([...admins.values()].map(({ details: _, ...rest }) => rest));
	expect(byId(mine).get('tv')).toMatchObject({
		name: 'room.check.tv.name',
		state: 'ready',
		line: 'Living room TV is showing the party.',
		box: false,
		lastChecked: new Date(T0).toISOString()
	});
	expect(byId(mine).get('make')).toMatchObject({
		box: true,
		line: 'New songs from online take about 2 min to get ready.'
	});
});

test('hide for the room: a box check by a non-host guest with a host present is forbidden; the host may', async () => {
	const { app, facts, changes } = installApp();
	facts.workers = [];
	const host = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	app.rooms.takeHost(app.activeRoomId, host.id, T0);
	const refused = await putHidden(ana.cookies, 'make', true);
	expect(refused.status).toBe(403);
	expect(await body(refused)).toEqual({ ok: false, code: 'forbidden', retryable: false });
	expect(byId(await checksOf(ana.cookies)).get('make')?.hiddenForRoom).toBeUndefined();

	expect((await putHidden(host.cookies, 'make', true)).status).toBe(200);
	const make = byId(await checksOf(ana.cookies)).get('make')!;
	// No `skip` state: a hidden check stays not ready, with who and when.
	expect(make).toMatchObject({
		state: 'not-ready',
		hiddenForRoom: { by: { singerId: host.id }, at: new Date(T0).toISOString() }
	});
	expect(changes.flat()).toContainEqual({
		key: 'notice.box-hidden',
		by: { singerId: host.id },
		what: 'make',
		at: new Date(T0).toISOString()
	});
	expect((await putHidden(host.cookies, 'make', false)).status).toBe(200);
	expect(byId(await checksOf(ana.cookies)).get('make')?.hiddenForRoom).toBeUndefined();
	// A ready box check has nothing to hide: stored nowhere, and the TV says nothing.
	const said = changes.flat().length;
	expect((await putHidden(host.cookies, 'space', true)).status).toBe(200);
	expect(changes.flat().length).toBe(said);
	expect(app.checks.marks.marks(app.activeRoomId).has('space')).toBe(false);
});

test('DL-BLD-55: with no host, a guest still cannot hide a box check for the room; an admin can, whatever the host', async () => {
	const { app, facts } = installApp();
	facts.space = { freeBytes: 1.9e9, songs: 3 };
	const ana = joined(app, 'Ana');
	expect((await putHidden(ana.cookies, 'space', true)).status).toBe(403);
	app.rooms.takeHost(app.activeRoomId, joined(app, 'Maya').id, T0);
	expect((await putHidden(withAdmin(app, ana.token), 'space', true)).status).toBe(200);
	expect(byId(await checksOf(ana.cookies)).get('space')?.hiddenForRoom?.by).toEqual({ singerId: ana.id });
});

test('hard checks (tv, join) are forbidden for everyone; room checks (sound, test) are anyone joined’s', async () => {
	const { app, facts } = installApp();
	facts.tvName = null;
	facts.lastPlayed = null;
	const host = joined(app, 'Maya');
	app.rooms.takeHost(app.activeRoomId, host.id, T0);
	const both = withAdmin(app, host.token);
	for (const id of ['tv', 'join']) expect((await putHidden(both, id, true)).status).toBe(403);
	const ana = joined(app, 'Ana');
	expect((await putHidden(ana.cookies, 'test', true)).status).toBe(200);
	expect((await putHidden(ana.cookies, 'sound', true)).status).toBe(200);
	const checks = byId(await checksOf(ana.cookies));
	expect(checks.get('test')?.hiddenForRoom?.by).toEqual({ singerId: ana.id });
	expect(checks.get('sound')?.hiddenForRoom).toBeDefined();
	expect((await putHidden(ana.cookies, 'nope', true)).status).toBe(404);
	expect((await putHidden(ana.cookies, 'test', 'yes')).status).toBe(400);
});

test('a skip lasts until the problem clears: once ready, the mark is gone, and the next failure shows again', async () => {
	const { app, facts } = installApp();
	facts.workers = [];
	const host = joined(app, 'Maya');
	app.rooms.takeHost(app.activeRoomId, host.id, T0);
	await putHidden(host.cookies, 'make', true);
	facts.workers = allReady().workers;
	await app.checks.refresh(app as never);
	expect(app.checks.marks.marks(app.activeRoomId).has('make')).toBe(false);
	facts.workers = [];
	expect(byId(await app.checks.refresh(app as never)).get('make')).toMatchObject({ state: 'not-ready' });
	expect(byId(app.checks.list()).get('make')?.hiddenForRoom).toBeUndefined();
});

test('the sound check: test plays the chime and asks, heard answers; no TV is stale, a song on stage is cooldown', async () => {
	const { app, chimes, setChime } = installApp();
	const ana = joined(app, 'Ana');
	expect(byId(await checksOf(ana.cookies)).get('sound')).toMatchObject({
		state: 'not-ready',
		fix: { label: 'Play it again', action: 'sound.test' }
	});
	expect((await soundTest(ev(ana.cookies, 'POST'))).status).toBe(200);
	expect(chimes).toEqual(['ok']);
	expect(byId(await checksOf(ana.cookies)).get('sound')).toMatchObject({
		state: 'needs-you',
		line: 'Did you hear the test sound on the TV?',
		fix: { action: 'sound.heard' }
	});
	expect((await soundHeard(ev(ana.cookies, 'POST', {}, { heard: 'yes' }))).status).toBe(400);
	expect((await soundHeard(ev(ana.cookies, 'POST', {}, { heard: true }))).status).toBe(200);
	expect(byId(await checksOf(ana.cookies)).get('sound')).toMatchObject({
		state: 'ready',
		line: 'You heard the test sound.'
	});
	await soundHeard(ev(ana.cookies, 'POST', {}, { heard: false }));
	expect(byId(await checksOf(ana.cookies)).get('sound')?.state).toBe('not-ready');

	setChime('mid-song');
	const busy = await soundTest(ev(ana.cookies, 'POST'));
	expect(busy.status).toBe(429);
	expect(await body(busy)).toEqual({
		ok: false,
		code: 'cooldown',
		retryable: false,
		detail: { reason: 'song-playing' }
	});
	setChime('no-tv');
	const none = await soundTest(ev(ana.cookies, 'POST'));
	expect(none.status).toBe(409);
	expect(await body(none)).toEqual({ ok: false, code: 'stale', retryable: false });
});

test('recheck: any joined person, once per check every 5 s (429 with Retry-After), and make asks the makers', async () => {
	const { app, rechecks } = installApp();
	const ana = joined(app, 'Ana');
	const res = await recheck(ev(ana.cookies, 'POST', { id: 'make' }));
	expect(res.status).toBe(200);
	expect(rechecks()).toBe(1);
	// Asked, not answered yet: the maker reads Checking until a lyrics check lands.
	expect((await body(res)).data).toMatchObject({ id: 'make', state: 'checking' });
	const again = await recheck(ev(ana.cookies, 'POST', { id: 'make' }));
	expect(again.status).toBe(429);
	expect(again.headers.get('retry-after')).toBe('5');
	expect(await body(again)).toEqual({ ok: false, code: 'rate_limited', retryable: true });
	expect((await recheck(ev(ana.cookies, 'POST', { id: 'tv' }))).status).toBe(200);
	app.clock += 5_000;
	expect((await recheck(ev(ana.cookies, 'POST', { id: 'make' }))).status).toBe(200);
	expect((await recheck(ev(ana.cookies, 'POST', { id: 'nope' }))).status).toBe(404);
});

test('room.patch: a change in a check tells the room; a rebuild that only moves lastChecked does not', async () => {
	const { app, facts, changes } = installApp();
	await app.checks.refresh(app as never);
	const before = changes.length;
	app.clock += 15_000;
	await app.checks.refresh(app as never);
	expect(changes.length).toBe(before);
	facts.tvName = null;
	await app.checks.refresh(app as never);
	expect(changes.length).toBe(before + 1);
});

test('admin box-warnings: un-hide answers a restore that re-hides with the original who and when, once, within 10 s', async () => {
	const { app, facts } = installApp();
	facts.workers = [];
	const host = joined(app, 'Maya');
	app.rooms.takeHost(app.activeRoomId, host.id, T0);
	await putHidden(host.cookies, 'make', true);
	const admin = adminOf(app);
	app.clock += 60_000;
	const shown = await body(await adminHide(ev(admin, 'PUT', { id: 'make' }, { hidden: false })));
	const restore = shown.data.restore;
	expect(typeof restore.sig).toBe('string');
	expect({ by: restore.by, at: restore.at }).toEqual({ by: { singerId: host.id }, at: new Date(T0).toISOString() });
	expect(app.checks.marks.marks(app.activeRoomId).get('make')?.hidden).toBeUndefined();

	// A forged or altered restore is refused, and does not spend the real one.
	const altered = { ...restore, by: { singerId: 'someone-else' } };
	expect((await adminHide(ev(admin, 'PUT', { id: 'make' }, { hidden: true, restore: altered }))).status).toBe(410);
	expect((await adminHide(ev(admin, 'PUT', { id: 'space' }, { hidden: true, restore }))).status).toBe(410);
	expect((await adminHide(ev(admin, 'PUT', { id: 'make' }, { hidden: true, restore }))).status).toBe(200);
	expect(app.checks.marks.marks(app.activeRoomId).get('make')?.hidden).toEqual({ by: { singerId: host.id }, at: T0 });
	expect((await adminHide(ev(admin, 'PUT', { id: 'make' }, { hidden: true, restore }))).status).toBe(410);

	await adminHide(ev(admin, 'PUT', { id: 'make' }, { hidden: false }));
	const late = (await body(await adminHide(ev(admin, 'PUT', { id: 'make' }, { hidden: false })))).data;
	expect(late).toEqual({});
});

test('admin box-warnings: an expired restore is undo_expired; only box checks; admin only', async () => {
	const { app, facts } = installApp();
	facts.workers = [];
	const host = joined(app, 'Maya');
	app.rooms.takeHost(app.activeRoomId, host.id, T0);
	await putHidden(host.cookies, 'make', true);
	const admin = adminOf(app);
	const { restore } = (await body(await adminHide(ev(admin, 'PUT', { id: 'make' }, { hidden: false })))).data;
	app.clock += 10_000;
	const late = await adminHide(ev(admin, 'PUT', { id: 'make' }, { hidden: true, restore }));
	expect(late.status).toBe(410);
	expect(await body(late)).toEqual({ ok: false, code: 'undo_expired', retryable: false });
	expect((await adminHide(ev(admin, 'PUT', { id: 'sound' }, { hidden: true }))).status).toBe(404);
	expect((await adminHide(ev(admin, 'PUT', { id: 'make' }, {}))).status).toBe(400);
	expect((await adminHide(ev(host.cookies, 'PUT', { id: 'make' }, { hidden: true }))).status).toBe(401);
	// An admin's own skip, with no phone in the room, is stored and shown.
	expect((await adminHide(ev(admin, 'PUT', { id: 'make' }, { hidden: true }))).status).toBe(200);
	expect(app.checks.marks.marks(app.activeRoomId).get('make')?.hidden?.at).toBe(app.clock);
});

// ENC-API-051 (03 D-14): Ask the admin.
const askAbout = (cookies: unknown, id: string) => ask(ev(cookies, 'POST', { id }));
const markSeen = (cookies: unknown, id: string, method = 'POST') =>
	(method === 'POST' ? seenPost : seenDelete)(ev(cookies, method, { id }));

test('D-14: an ask keeps the check Not ready with askedAdmin, under a host lock; asking again replaces who and when', async () => {
	const { app, facts } = installApp();
	facts.workers = [];
	const host = joined(app, 'Maya');
	app.rooms.takeHost(app.activeRoomId, host.id, T0);
	app.rooms.setHostLocks(app.activeRoomId, ['settings', 'line', 'people', 'screens', 'playback', 'skip', 'night']);
	const sam = joined(app, 'Sam');
	const res = await askAbout(sam.cookies, 'make');
	expect(res.status).toBe(200);
	expect(await body(res)).toEqual({ ok: true, data: { askedAt: new Date(T0).toISOString() } });
	const make = byId(await checksOf(sam.cookies)).get('make')!;
	expect(make.state).toBe('not-ready');
	expect(make.askedAdmin).toEqual({ by: { singerId: sam.id }, at: new Date(T0).toISOString() });

	app.clock += 60_000;
	const ana = joined(app, 'Ana');
	await askAbout(ana.cookies, 'make');
	expect(byId(app.checks.list()).get('make')?.askedAdmin).toEqual({
		by: { singerId: ana.id },
		at: new Date(app.clock).toISOString()
	});
	expect(app.checks.needsYou(app as never)).toHaveLength(1);
});

test('D-14: only a box problem can be asked about; a ready one is stale; not joined is 401', async () => {
	const { app, facts } = installApp();
	const sam = joined(app, 'Sam');
	expect((await askAbout(sam.cookies, 'sound')).status).toBe(400);
	expect((await askAbout(sam.cookies, 'nope')).status).toBe(404);
	expect((await askAbout(jar({}), 'make')).status).toBe(401);
	// Every check ready: nothing to ask about, and nothing is left stored.
	const ready = await askAbout(sam.cookies, 'make');
	expect(ready.status).toBe(409);
	expect((await body(ready)).code).toBe('stale');
	expect(app.checks.needsYou(app as never)).toEqual([]);
	facts.workers = [];
	expect((await askAbout(sam.cookies, 'make')).status).toBe(200);
});

test('D-14: the ask is a Needs you item; Mark as seen removes it, its Undo within 10 s brings it back', async () => {
	const { app, facts } = installApp();
	facts.workers = [];
	const sam = joined(app, 'Sam');
	await askAbout(sam.cookies, 'make');
	expect(app.checks.needsYou(app as never)).toEqual([
		{
			id: 'ask-make',
			level: 'info',
			kind: 'ask',
			checkId: 'make',
			params: { name: 'Sam', check: 'make' },
			at: new Date(T0).toISOString()
		}
	]);
	const admin = adminOf(app);
	expect((await markSeen(sam.cookies, 'ask-make')).status).toBe(401);
	expect((await markSeen(admin, 'ask-space')).status).toBe(404);
	expect((await markSeen(admin, 'ask-make')).status).toBe(200);
	expect(app.checks.needsYou(app as never)).toEqual([]);

	app.clock += 9_000;
	expect((await markSeen(admin, 'ask-make', 'DELETE')).status).toBe(200);
	expect(app.checks.needsYou(app as never)).toHaveLength(1);

	await markSeen(admin, 'ask-make');
	app.clock += 10_001;
	const late = await markSeen(admin, 'ask-make', 'DELETE');
	expect(late.status).toBe(410);
	expect((await body(late)).code).toBe('undo_expired');
	expect(app.checks.needsYou(app as never)).toEqual([]);

	// Asking again is a new ask: it is back under Needs you.
	await askAbout(sam.cookies, 'make');
	expect(app.checks.needsYou(app as never)).toHaveLength(1);
});

test('D-14: a check that turns Ready clears its ask, its askedAdmin and its Needs you item', async () => {
	const { app, facts } = installApp();
	facts.workers = [];
	const sam = joined(app, 'Sam');
	await askAbout(sam.cookies, 'make');
	await markSeen(adminOf(app), 'ask-make');
	facts.workers = allReady().workers;
	const make = byId(await app.checks.refresh(app as never)).get('make')!;
	expect(make.state).toBe('ready');
	expect(make.askedAdmin).toBeUndefined();
	expect(app.checks.needsYou(app as never)).toEqual([]);
	expect(app.checks.seen.seenAt('ask-make')).toBeUndefined();
	// The problem coming back is not asked about until someone asks again.
	facts.workers = [];
	expect(byId(await app.checks.refresh(app as never)).get('make')?.askedAdmin).toBeUndefined();
});

test('D-14: with no admin signed in, the ask is stored, and an admin who signs in later finds it', async () => {
	const { app, facts } = installApp();
	facts.workers = [];
	expect((await askAbout(joined(app, 'Sam').cookies, 'make')).status).toBe(200);
	// A fresh service over the same database, as after a restart: the ask is still there.
	const later = new RoomChecks(app.db, async () => ({ ...facts, sound: 'untested', recheckAt: null, now: T0 }));
	expect(later.needsYou(app as never).map((i) => i.id)).toEqual(['ask-make']);
});
