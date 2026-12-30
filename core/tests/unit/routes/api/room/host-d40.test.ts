// ENC-API-140 (03 D-40) contract tests on top of D-02: Lock everything as a flag, the Undo of Stop being host, Cancel,
// the answers back to the inviter, Ask the host, the pending invite on both phones' state, and the host write cap.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { HOST_INVITE_MS } from '$lib/server/rooms/invite-repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { roomGate } from '$lib/server/rooms/room-gate';
import { expireInvite, inviteViews } from '$lib/server/rooms/handover';
import { ASK_COOLDOWN_MS, RESTORE_MS } from '$lib/server/rooms/host-service';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { POST as take, DELETE as stop } from '$routes/api/room/host/+server';
import { PUT as putLocks } from '$routes/api/room/host/locks/+server';
import { POST as ask } from '$routes/api/room/host/ask/+server';
import { POST as handover } from '$routes/api/room/host/handover/+server';
import { DELETE as cancel } from '$routes/api/room/host/handover/[id]/+server';
import { POST as decline } from '$routes/api/room/host/handover/[id]/decline/+server';
import type { PlaybackState } from '$lib/contract';
import type { RoomNotice, ServerFrame } from '$lib/contract/socket';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { routeEvent } from '../../../server/http/route-event';
import { factsFor, nothingSung, WARMUP } from '../../../server/realtime/room-facts';

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const notices: RoomNotice[] = [];
	const sent: [string, ServerFrame][] = [];
	const clock = { t: T0 };
	const app = {
		db,
		rooms,
		activeRoomId: rooms.create(T0).id,
		nights: { closedAt: () => null },
		singers: new SingerRepository(db),
		// An ask to take host reads whether this phone is a kept person's (#6162).
		people: new PeopleRepository(db),
		presence: new PresenceTracker(),
		settings: new SettingsRepository(db),
		state: new AuthoritativeState(),
		publish: () => {},
		outbox: {
			...quietOutbox(),
			roomChanged: (...n: RoomNotice[]) => void notices.push(...n),
			toSinger: (id: string, f: ServerFrame) => void sent.push([id, f])
		},
		now: () => clock.t
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, notices, sent, clock };
}
type App = ReturnType<typeof installApp>['app'];
afterEach(() => void delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY]);

const jar = (values: Record<string, string>) => ({ get: (n: string) => values[n], set: () => {}, delete: () => {} });
function joined(app: App, name: string) {
	const s = app.singers.create(name, 1, T0, app.activeRoomId);
	// In the room, as a join leaves them (an invite goes only to someone here or away).
	app.presence.connect(s.id, T0);
	return { id: s.id, cookies: jar({ [SESSION_COOKIE]: s.sessionToken }) };
}
const req = (method: string, body?: unknown) =>
	new Request('http://192.168.1.20:3000/api/room/host', {
		method,
		headers: body === undefined ? {} : { 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
type Who = { cookies: unknown };
const call = (fn: (e: never) => Response | Promise<Response>, who: Who, method: string, body?: unknown, id?: string) =>
	fn(
		routeEvent({
			cookies: who.cookies,
			request: req(method, body),
			url: new URL(req(method).url),
			params: { id: id ?? '' }
		}) as never
	);
const json = async (r: Response) => (await r.json()) as { ok: boolean; code?: string; data?: any };
const eventsTo = (sent: [string, ServerFrame][], id: string) =>
	sent.filter(([to, f]) => to === id && f.t === 'event').map(([, f]) => (f as Extract<ServerFrame, { t: 'event' }>).e);

test('D-40: Lock everything is a flag that keeps the single locks; turning it off brings them back', async () => {
	const { app, notices } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	await call(take, maya, 'POST');
	await call(putLocks, maya, 'PUT', { locks: ['skip'], all: false });
	const on = await json(await call(putLocks, maya, 'PUT', { locks: ['skip'], all: true }));
	expect(on.data.host).toMatchObject({ locks: ['skip'], all: true });
	expect(notices.at(-1)).toMatchObject({ key: 'notice.lock', what: 'all' });
	expect(roomGate(app as never, ana.id, 'line')).toMatchObject({ ok: false, code: 'locked' });
	await call(putLocks, maya, 'PUT', { locks: ['skip'], all: false });
	expect(roomGate(app as never, ana.id, 'line')).toEqual({ ok: true });
	expect(roomGate(app as never, ana.id, 'skip')).toMatchObject({ ok: false, code: 'locked' });
	expect((await call(putLocks, ana, 'PUT', { locks: [], all: true })).status).toBe(403);
});

test('D-40: Stop being host keeps its state 5 s for the same singer; restore brings it back exactly, once', async () => {
	const { app, notices, clock } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	await call(take, maya, 'POST');
	clock.t += 1_000;
	await call(putLocks, maya, 'PUT', { locks: ['skip', 'line'], all: true });
	expect((await call(stop, maya, 'DELETE')).status).toBe(200);
	expect(app.rooms.host(app.activeRoomId)).toBeNull();
	// Someone else's restore has nothing to restore.
	expect(await json(await call(take, ana, 'POST', { restore: {} }))).toMatchObject({ code: 'undo_expired' });
	notices.length = 0;
	clock.t += RESTORE_MS - 1;
	const back = await json(await call(take, maya, 'POST', { restore: {} }));
	expect(back.data.host).toEqual({
		by: { singerId: maya.id },
		since: new Date(T0).toISOString(),
		locks: ['skip', 'line'],
		all: true
	});
	expect(notices.map((n) => n.key)).toEqual(['notice.host']);
	expect((await call(take, maya, 'POST', { restore: {} })).status).toBe(200); // the current host: the same state
	await call(stop, maya, 'DELETE');
	clock.t += RESTORE_MS;
	expect(await json(await call(take, maya, 'POST', { restore: {} }))).toMatchObject({ code: 'undo_expired' });
	// Inside the window, but someone took host meanwhile.
	await call(take, maya, 'POST');
	await call(stop, maya, 'DELETE');
	await call(take, ana, 'POST');
	expect(await json(await call(take, maya, 'POST', { restore: {} }))).toMatchObject({ code: 'host_taken' });
});

test('D-40: the host cancels a pending invite; the invitee hears host.invite-cancelled; refusals per role', async () => {
	const { app, sent, clock } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	const ben = joined(app, 'Ben');
	await call(take, maya, 'POST');
	const { id } = (await json(await call(handover, maya, 'POST', { to: ana.id }))).data.invite;
	expect((await call(cancel, ben, 'DELETE', {}, id)).status).toBe(403);
	expect((await call(cancel, maya, 'DELETE', {}, 'nope')).status).toBe(404);
	expect((await call(cancel, { cookies: jar({}) }, 'DELETE', {}, id)).status).toBe(401);
	expect(await json(await call(cancel, maya, 'DELETE', {}, id))).toEqual({ ok: true, data: {} });
	expect(eventsTo(sent, ana.id).at(-1)).toEqual({ kind: 'host.invite-cancelled', id });
	expect(app.rooms.invites.inviteById(id)?.status).toBe('cancelled');
	expect(await json(await call(cancel, maya, 'DELETE', {}, id))).toMatchObject({ code: 'invite_expired' });
	// A new invite replacing a pending one cancels it to its invitee.
	const first = (await json(await call(handover, maya, 'POST', { to: ana.id }))).data.invite.id;
	await call(handover, maya, 'POST', { to: ben.id });
	expect(eventsTo(sent, ana.id).at(-1)).toEqual({ kind: 'host.invite-cancelled', id: first });
	clock.t += HOST_INVITE_MS;
	const late = (await json(await call(handover, maya, 'POST', { to: ana.id }))).data.invite.id;
	clock.t += HOST_INVITE_MS;
	expect(await json(await call(cancel, maya, 'DELETE', {}, late))).toMatchObject({ code: 'invite_expired' });
});

test('D-40: a decline and an expiry each tell the inviter with host.invite-answer', async () => {
	const { app, sent, clock } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	await call(take, maya, 'POST');
	const a = (await json(await call(handover, maya, 'POST', { to: ana.id }))).data.invite.id;
	await call(decline, ana, 'POST', {}, a);
	expect(eventsTo(sent, maya.id).at(-1)).toEqual({
		kind: 'host.invite-answer',
		id: a,
		answer: 'declined',
		by: { singerId: ana.id }
	});
	const b = (await json(await call(handover, maya, 'POST', { to: ana.id }))).data.invite.id;
	clock.t += HOST_INVITE_MS;
	expect(expireInvite(app as never, b)).toBe(true);
	expect(eventsTo(sent, maya.id).at(-1)).toMatchObject({ kind: 'host.invite-answer', id: b, answer: 'expired' });
	expect(expireInvite(app as never, b)).toBe(false);
});

test("D-40: the pending invite is on the host's own state and the invitee's me, and nobody else's", async () => {
	const { app } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	const ben = joined(app, 'Ben');
	await call(take, maya, 'POST');
	const inv = (await json(await call(handover, maya, 'POST', { to: ana.id }))).data.invite;
	const sync: Sync = { type: 'queue:sync', rev: 1, entries: [], singers: [], media: [], online: [], away: [] };
	sync.singers = [maya, ana, ben].map((s, i) => ({
		id: s.id,
		displayName: `S${i}`,
		color: '#e5484d',
		slot: 1,
		joinedAt: T0
	}));
	const idle: PlaybackState = {
		currentEntryId: null,
		positionSec: 0,
		isPlaying: false,
		keyShift: 0,
		background: null,
		guideLevel: null
	};
	const as = (viewer: string | undefined) =>
		buildRoomSnapshot(
			sync,
			idle,
			factsFor({
				roomId: app.activeRoomId,
				code: 'ABC123',
				viewer,
				tvStatus: 'none',
				now: app.now(),
				cheers: EMPTY_CHEERS,
				host: app.rooms.host(app.activeRoomId),
				handover: inviteViews(app as never),
				started: true,
				canKey: true,
				cap: 20,
				phase: WARMUP,
				recap: nothingSung(0)
			})
		);
	expect(as(maya.id).room.host?.invite).toEqual(inv);
	expect(as(ana.id).room.host?.invite).toBeUndefined();
	expect(as(ana.id).me.hostInvite).toEqual({ id: inv.id, from: { singerId: maya.id }, expiresAt: inv.expiresAt });
	expect(as(ben.id).room.host?.invite).toBeUndefined();
	expect(as(ben.id).me.hostInvite).toBeUndefined();
	expect(as(undefined).room.host?.invite).toBeUndefined();
});

test('D-40: Ask the host nudges the host once per target per 2 min; no host, or the host, is 403', async () => {
	const { app, sent, clock } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	expect((await call(ask, ana, 'POST', { control: 'skip' })).status).toBe(403);
	await call(take, maya, 'POST');
	expect(await json(await call(ask, ana, 'POST', { control: 'skip' }))).toEqual({ ok: true, data: {} });
	expect(eventsTo(sent, maya.id).at(-1)).toEqual({ kind: 'host.asked', by: { singerId: ana.id }, control: 'skip' });
	expect(await json(await call(ask, ana, 'POST', { control: 'skip' }))).toMatchObject({ code: 'cooldown' });
	expect((await call(ask, ana, 'POST', { control: 'host' })).status).toBe(200);
	clock.t += ASK_COOLDOWN_MS;
	expect((await call(ask, ana, 'POST', { control: 'skip' })).status).toBe(200);
	expect((await call(ask, maya, 'POST', { control: 'skip' })).status).toBe(403);
	for (const bad of [{}, { control: 'nope' }]) expect((await call(ask, ana, 'POST', bad)).status).toBe(400);
	expect((await call(ask, { cookies: jar({}) }, 'POST', { control: 'skip' })).status).toBe(401);
});

test('D-40: more than 20 host writes a minute from one singer is 429 rate_limited', async () => {
	const { app, clock } = installApp();
	const maya = joined(app, 'Maya');
	await call(take, maya, 'POST');
	for (let i = 0; i < 19; i++)
		expect((await call(putLocks, maya, 'PUT', { locks: [], all: i % 2 === 0 })).status).toBe(200);
	const over = await call(putLocks, maya, 'PUT', { locks: [], all: false });
	expect(over.status).toBe(429);
	expect(await json(over)).toMatchObject({ code: 'rate_limited' });
	clock.t += 60_000;
	expect((await call(putLocks, maya, 'PUT', { locks: [], all: false })).status).toBe(200);
});

test('#5036: invites and their answers are host writes: a hostless guest’s 21st invite in a minute is 429', async () => {
	const { app, sent } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	let id = '';
	for (let i = 0; i < 20; i++) {
		const res = await call(handover, ana, 'POST', { to: maya.id });
		expect(res.status).toBe(200);
		id = (await json(res)).data.invite.id;
	}
	const before = sent.length;
	const over = await call(handover, ana, 'POST', { to: maya.id });
	expect(over.status).toBe(429);
	expect(over.headers.get('retry-after')).toBe('60');
	expect(sent).toHaveLength(before);
	// The invitee's answer is charged to the invitee, not the inviter.
	expect((await call(decline, maya, 'POST', {}, id)).status).toBe(200);
});

test('D-40: a hostless invite names who sent it on the invitee’s state, and its answer goes back to them', async () => {
	const { app, sent } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	const inv = (await json(await call(handover, maya, 'POST', { to: ana.id }))).data.invite;
	expect(app.rooms.invites.inviteById(inv.id)).toMatchObject({ fromSingerId: null, askedBy: maya.id });
	// A reload rebuilds the invitee's sheet from this: it names Maya, not Ana herself.
	expect(inviteViews(app as never).mine).toEqual({ id: inv.id, from: { singerId: maya.id }, expiresAt: inv.expiresAt });
	await call(decline, ana, 'POST', {}, inv.id);
	expect(eventsTo(sent, maya.id).at(-1)).toMatchObject({ kind: 'host.invite-answer', id: inv.id, answer: 'declined' });
});

test('#4740 review: whoever sent an invite takes it back, in a room with no host too; nobody else may', async () => {
	const { app, sent } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	const ben = joined(app, 'Ben');
	const { id } = (await json(await call(handover, ana, 'POST', { to: maya.id }))).data.invite;
	expect((await call(cancel, ben, 'DELETE', {}, id)).status).toBe(403);
	expect((await call(cancel, maya, 'DELETE', {}, id)).status).toBe(403);
	expect(await json(await call(cancel, ana, 'DELETE', {}, id))).toEqual({ ok: true, data: {} });
	expect(eventsTo(sent, maya.id).at(-1)).toEqual({ kind: 'host.invite-cancelled', id });
	expect(app.rooms.invites.inviteById(id)?.status).toBe('cancelled');
});
