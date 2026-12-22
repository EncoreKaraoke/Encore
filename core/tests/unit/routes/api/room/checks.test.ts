// ENC-API-050 (03 D-13): the setup checks' routes. Anyone joined reads and runs them under every lock; a guest never
// sees the admin's details; hiding a box check for the room is the host's or an admin's (DL-BLD-55), a hard check
// nobody's; the admin's un-hide answers a signed restore that puts the original who and when back.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { RoomChecks } from '$lib/server/checks/service';
import { createSigner } from '$lib/server/signed-token';
import { quietOutbox } from '$lib/server/ports/room-outbox';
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
import { POST as seen, DELETE as unsee } from '$routes/api/admin/needs-you/[id]/seen/+server';
import { NeedsYouSeen } from '$lib/server/admin/needs-you-seen-repository';
import { routeEvent } from '../../../server/http/route-event';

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
	lastPlayed: { title: 'Valerie' },
	adminName: 'Ruth'
});

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const facts = allReady();
	const changes: RoomNotice[][] = [];
	const chimes: string[] = [];
	let chime: 'ok' | 'no-tv' | 'mid-song' = 'ok';
	let rechecks = 0;
	let builds = 0;
	const app = {
		db,
		rooms,
		activeRoomId: rooms.create(T0).id,
		nights: { closedAt: () => null },
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		hostKey: new HostKey(new KeySessions(db), 'correct-horse-battery-staple-host'),
		signer: createSigner(undefined, (): number => app.clock),
		checks: new RoomChecks(db, async (a, sound, recheckAt): Promise<CheckFacts> => {
			builds++;
			return { ...facts, sound, recheckAt, now: a.now() };
		}),
		screens: {
			chime: () => {
				chimes.push(chime);
				return chime;
			}
		},
		needsYouSeen: new NeedsYouSeen(db),
		workerHub: { recheck: () => ++rechecks },
		outbox: { ...quietOutbox(), roomChanged: (...n: RoomNotice[]) => void changes.push(n) },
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
		rechecks: () => rechecks,
		builds: () => builds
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
	routeEvent({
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
		line: '',
		fix: { label: 'Play the test sound', action: 'sound.test' }
	});
	// #5034: no chime has played, so there is nothing to answer, and the check stays as it was.
	const early = await soundHeard(ev(ana.cookies, 'POST', {}, { heard: true }));
	expect([early.status, (await body(early)).code]).toEqual([409, 'stale']);
	expect(byId(await checksOf(ana.cookies)).get('sound')?.state).toBe('not-ready');
	expect((await soundTest(ev(ana.cookies, 'POST'))).status).toBe(200);
	expect(chimes).toEqual(['ok']);
	expect(byId(await checksOf(ana.cookies)).get('sound')).toMatchObject({
		state: 'needs-you',
		line: 'Did you hear it?',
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

test('#5036: the chime is a write on the shared bucket: the 11th in a minute is 429 with Retry-After, and rings nothing', async () => {
	const { app, chimes } = installApp();
	const ana = joined(app, 'Ana');
	for (let i = 0; i < 10; i++) expect((await soundTest(ev(ana.cookies, 'POST'))).status).toBe(200);
	const limited = await soundTest(ev(ana.cookies, 'POST'));
	expect(limited.status).toBe(429);
	expect(limited.headers.get('retry-after')).toBe('6');
	expect(await body(limited)).toEqual({ ok: false, code: 'rate_limited', retryable: true });
	expect(chimes).toHaveLength(10);
	// Another phone is unaffected.
	expect((await soundTest(ev(joined(app, 'Maya').cookies, 'POST'))).status).toBe(200);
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

test('#5273: with no address declared, the first phone from another machine makes Phones can join ready, once', async () => {
	const { app, facts, changes } = installApp();
	facts.joinAddress = null;
	const join = async () => (await app.checks.refresh(app as never)).find((c) => c.id === 'join')?.state;
	expect(await join()).toBe('not-ready');
	const before = changes.length;
	await app.checks.phoneJoined(app as never);
	expect(changes.length).toBe(before + 1);
	expect(await join()).toBe('ready');
	await app.checks.phoneJoined(app as never);
	expect(changes.length).toBe(before + 1);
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
	// A joined phone, the host's included, is 403 admin_only (D-46); no session at all is 401.
	expect((await adminHide(ev(host.cookies, 'PUT', { id: 'make' }, { hidden: true }))).status).toBe(403);
	expect((await adminHide(ev(jar({}), 'PUT', { id: 'make' }, { hidden: true }))).status).toBe(401);
	// An admin's own skip, with no phone in the room, is stored and shown.
	expect((await adminHide(ev(admin, 'PUT', { id: 'make' }, { hidden: true }))).status).toBe(200);
	expect(app.checks.marks.marks(app.activeRoomId).get('make')?.hidden?.at).toBe(app.clock);
});

// ENC-API-051 (03 D-14): Ask the admin.
const checkOf = async (cookies: unknown, id: string) => (await checksOf(cookies)).find((c) => c.id === id)!;

test('D-14 ask: the check shows who was asked and when; a second ask moves who and when, not a second ask', async () => {
	const { app, facts } = installApp();
	facts.workers = [];
	const maya = joined(app, 'Maya');
	const res = await ask(ev(maya.cookies, 'POST', { id: 'make' }));
	expect(res.status).toBe(200);
	expect((await body(res)).data).toEqual({ askedAt: new Date(T0).toISOString() });
	expect((await checkOf(maya.cookies, 'make')).askedAdmin).toEqual({
		by: { singerId: maya.id },
		at: new Date(T0).toISOString(),
		admin: 'Ruth'
	});
	const sam = joined(app, 'Sam');
	app.clock = T0 + 6_000;
	expect((await ask(ev(sam.cookies, 'POST', { id: 'make' }))).status).toBe(200);
	expect((await checkOf(sam.cookies, 'make')).askedAdmin).toMatchObject({
		by: { singerId: sam.id },
		at: new Date(T0 + 6_000).toISOString()
	});
	expect(app.checks.marks.marks(app.activeRoomId).size).toBe(1);
});

test('D-14 ask: once per check every 5 s; a repeat inside the window is rate_limited and rebuilds nothing', async () => {
	const { app, facts, builds } = installApp();
	facts.workers = [];
	const maya = joined(app, 'Maya');
	expect((await ask(ev(maya.cookies, 'POST', { id: 'make' }))).status).toBe(200);
	// One build for the cold list and one for the ask itself; a warm ask builds once.
	expect(builds()).toBe(2);
	app.clock = T0 + 4_999;
	const again = await ask(ev(maya.cookies, 'POST', { id: 'make' }));
	expect([again.status, (await body(again)).code]).toEqual([429, 'rate_limited']);
	expect(again.headers.get('retry-after')).toBe('5');
	expect(builds()).toBe(2);
	// Another check is its own window, and the window ends at 5 s.
	expect((await ask(ev(maya.cookies, 'POST', { id: 'space' }))).status).not.toBe(429);
	app.clock = T0 + 5_000;
	const before = builds();
	expect((await ask(ev(maya.cookies, 'POST', { id: 'make' }))).status).toBe(200);
	expect(builds()).toBe(before + 1);
});

test('D-14 ask: joined only, box checks only, and nothing to ask on a ready check', async () => {
	const { app } = installApp();
	const maya = joined(app, 'Maya');
	expect((await ask(ev(jar({}), 'POST', { id: 'make' }))).status).toBe(401);
	expect((await body(await ask(ev(maya.cookies, 'POST', { id: 'nope' })))).code).toBe('not_found');
	expect((await body(await ask(ev(maya.cookies, 'POST', { id: 'sound' })))).code).toBe('forbidden');
	const ready = await ask(ev(maya.cookies, 'POST', { id: 'make' }));
	expect([ready.status, (await body(ready)).code]).toEqual([409, 'stale']);
	expect(app.checks.marks.marks(app.activeRoomId).size).toBe(0);
});

test('D-14/D-46 seen: marked seen, the ask stays (flag set) and the phone keeps "Asked"; Undo within 10 s; Ready clears both', async () => {
	const { app, facts } = installApp();
	facts.workers = [];
	const maya = joined(app, 'Maya');
	await ask(ev(maya.cookies, 'POST', { id: 'make' }));
	// Admin only, and only an ask that exists.
	expect((await seen(ev(maya.cookies, 'POST', { id: 'ask-make' }))).status).toBe(403);
	expect((await seen(ev(adminOf(app), 'POST', { id: 'ask-space' }))).status).toBe(404);
	expect((await seen(ev(adminOf(app), 'POST', { id: 'make' }))).status).toBe(404);
	const marked = await seen(ev(adminOf(app), 'POST', { id: 'ask-make' }));
	expect(marked.status).toBe(200);
	// The admin home's Undo toast lasts the window the server answers.
	expect((await marked.json()).data).toEqual({ undoMs: 10_000 });
	expect(app.needsYouSeen.seenIds()).toEqual(new Set(['ask-make']));
	expect((await checkOf(maya.cookies, 'make')).askedAdmin).toBeDefined();

	// Undo: inside 10 s it is unseen; not marked, it is 404; past 10 s, 410 and the mark stays.
	app.clock = T0 + 9_000;
	expect((await unsee(ev(maya.cookies, 'DELETE', { id: 'ask-make' }))).status).toBe(403);
	expect((await unsee(ev(adminOf(app), 'DELETE', { id: 'ask-make' }))).status).toBe(200);
	expect(app.needsYouSeen.seenIds().size).toBe(0);
	expect((await unsee(ev(adminOf(app), 'DELETE', { id: 'ask-make' }))).status).toBe(404);
	await seen(ev(adminOf(app), 'POST', { id: 'ask-make' }));
	app.clock = T0 + 9_000 + 10_001;
	const late = await unsee(ev(adminOf(app), 'DELETE', { id: 'ask-make' }));
	expect([late.status, (await body(late)).code]).toEqual([410, 'undo_expired']);
	expect(app.needsYouSeen.seenIds().size).toBe(1);

	// Asking again is news: unseen. A check that turns Ready clears the ask and the flag.
	await ask(ev(maya.cookies, 'POST', { id: 'make' }));
	expect(app.needsYouSeen.seenIds().size).toBe(0);
	await seen(ev(adminOf(app), 'POST', { id: 'ask-make' }));
	facts.workers = allReady().workers;
	expect((await checkOf(maya.cookies, 'make')).state).toBe('ready');
	expect(app.checks.marks.marks(app.activeRoomId).get('make')).toBeUndefined();
	expect(app.needsYouSeen.seenIds().size).toBe(0);
});

test('D-14 ask: with no admin login the check names nobody, so the client says "the box\'s admin"', async () => {
	const { app, facts } = installApp();
	facts.workers = [];
	facts.adminName = null;
	const maya = joined(app, 'Maya');
	await ask(ev(maya.cookies, 'POST', { id: 'make' }));
	expect((await checkOf(maya.cookies, 'make')).askedAdmin?.admin).toBeNull();
});
