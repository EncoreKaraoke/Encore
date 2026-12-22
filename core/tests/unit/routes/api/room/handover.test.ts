// D-02 contract tests: POST /api/room/host/handover, …/{id}/accept|decline, and the admin's
// POST /api/admin/rooms/{roomId}/release-host, through the real routes and RoomRepository. ENC-API-011 (#1911).
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { HOST_INVITE_MS } from '$lib/server/rooms/invite-repository';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { doLeave } from '$lib/server/singers/leave';
import { stopHost } from '$lib/server/rooms/host-service';
import { POST as takeRoute } from '$routes/api/room/host/+server';
import { POST as handoverRoute } from '$routes/api/room/host/handover/+server';
import { POST as acceptRoute } from '$routes/api/room/host/handover/[id]/accept/+server';
import { POST as declineRoute } from '$routes/api/room/host/handover/[id]/decline/+server';
import { POST as releaseRoute } from '$routes/api/admin/rooms/[roomId]/release-host/+server';
import type { RoomNotice, ServerFrame } from '$lib/contract/socket';
import type { SingersRoomDeps } from '$lib/server/singers/deps';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { hooked } from '../../../server/http/route-event';

const [take, handover, accept, decline] = [takeRoute, handoverRoute, acceptRoute, declineRoute].map(hooked);
const release = hooked(releaseRoute);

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
		hostKey: new HostKey(new KeySessions(db), 'correct-horse-battery-staple-handover'),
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

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

const jar = (values: Record<string, string>) => ({ get: (n: string) => values[n], set: () => {}, delete: () => {} });
function joined(app: App, name: string) {
	const s = app.singers.create(name, 1, T0, app.activeRoomId);
	// In the room, as a join leaves them (an invite goes only to someone here or away).
	app.presence.connect(s.id, T0);
	return { id: s.id, cookies: jar({ [SESSION_COOKIE]: s.sessionToken }) };
}
const req = (body?: unknown) =>
	new Request('http://192.168.1.20:3000/api/room/host/handover', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body ?? {})
	});
const invite = (cookies: unknown, to: unknown) => handover({ cookies, request: req({ to }) } as never);
const answer = (fn: typeof accept, cookies: unknown, id: string) =>
	fn({ cookies, request: req(), params: { id } } as never);
const body = async (r: Response) => (await r.json()) as { ok: boolean; code?: string; data?: Record<string, unknown> };

test('the host invites one person, who alone hears `host.invite`; accepting makes them host and the room hears notice.hostNow', async () => {
	const { app, notices, sent } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	await take({ cookies: maya.cookies } as never);
	app.rooms.setHostLocks(app.activeRoomId, ['skip']);
	const res = await invite(maya.cookies, ana.id);
	expect(res.status).toBe(200);
	const inv = (await body(res)).data!.invite as { id: string; to: unknown; expiresAt: string };
	expect(inv).toEqual({ id: inv.id, to: { singerId: ana.id }, expiresAt: new Date(T0 + HOST_INVITE_MS).toISOString() });
	expect(sent).toEqual([
		[
			ana.id,
			{ t: 'event', e: { kind: 'host.invite', id: inv.id, from: { singerId: maya.id }, expiresAt: inv.expiresAt } }
		]
	]);
	const ok = await answer(accept, ana.cookies, inv.id);
	expect(ok.status).toBe(200);
	expect(((await body(ok)).data!.host as { by: unknown }).by).toEqual({ singerId: ana.id });
	// The hand-over keeps the room's locks; the new host holds them.
	expect(app.rooms.host(app.activeRoomId)).toMatchObject({ by: { singerId: ana.id }, locks: ['skip'] });
	expect(notices.at(-1)).toMatchObject({ key: 'notice.hostNow', by: { singerId: ana.id } });
	// The hand-over ends the room's open invite: it is settled, and nothing is pending on either phone.
	expect(app.rooms.invites.inviteById(inv.id)?.status).toBe('accepted');
	expect(app.rooms.invites.pendingInvite(app.activeRoomId, app.now())).toBeNull();
	// Answered once: a second answer is too late.
	expect((await body(await answer(accept, ana.cookies, inv.id))).code).toBe('invite_expired');
});

test('an invite answered after 2 min gets 410 invite_expired, and hosting does not move', async () => {
	const { app, clock } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	await take({ cookies: maya.cookies } as never);
	const inv = (await body(await invite(maya.cookies, ana.id))).data!.invite as { id: string };
	clock.t = T0 + HOST_INVITE_MS;
	const late = await answer(accept, ana.cookies, inv.id);
	expect(late.status).toBe(410);
	expect(await late.json()).toEqual({ ok: false, code: 'invite_expired', retryable: false });
	expect((await answer(decline, ana.cookies, inv.id)).status).toBe(410);
	expect(app.rooms.host(app.activeRoomId)?.by.singerId).toBe(maya.id);
	expect(app.rooms.invites.inviteById(inv.id)?.status).toBe('expired');
});

test('a decline leaves the host as they were; only the invitee may answer', async () => {
	const { app, notices } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	const theo = joined(app, 'Theo');
	await take({ cookies: maya.cookies } as never);
	const inv = (await body(await invite(maya.cookies, ana.id))).data!.invite as { id: string };
	expect((await answer(accept, theo.cookies, inv.id)).status).toBe(403);
	expect((await answer(accept, maya.cookies, inv.id)).status).toBe(403);
	const res = await answer(decline, ana.cookies, inv.id);
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({ ok: true, data: {} });
	expect(app.rooms.host(app.activeRoomId)?.by.singerId).toBe(maya.id);
	expect(app.rooms.invites.inviteById(inv.id)?.status).toBe('declined');
	expect(notices.map((n) => n.key)).toEqual(['notice.host']);
});

test('a new invite replaces a pending one; the old one can no longer be accepted', async () => {
	const { app } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	const theo = joined(app, 'Theo');
	await take({ cookies: maya.cookies } as never);
	const first = (await body(await invite(maya.cookies, ana.id))).data!.invite as { id: string };
	const second = (await body(await invite(maya.cookies, theo.id))).data!.invite as { id: string };
	expect(app.rooms.invites.inviteById(first.id)?.status).toBe('cancelled');
	expect((await answer(accept, ana.cookies, first.id)).status).toBe(410);
	expect((await answer(accept, theo.cookies, second.id)).status).toBe(200);
	expect(app.rooms.host(app.activeRoomId)?.by.singerId).toBe(theo.id);
});

test('who may invite: the host, or anyone while there is none; never yourself, never someone not in the room', async () => {
	const { app } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	// No host: a plain invite to take host.
	const open = (await body(await invite(ana.cookies, maya.id))).data!.invite as { id: string };
	expect(app.rooms.invites.inviteById(open.id)?.fromSingerId).toBeNull();
	expect((await answer(accept, maya.cookies, open.id)).status).toBe(200);
	expect(app.rooms.host(app.activeRoomId)?.by.singerId).toBe(maya.id);
	// Now Maya is host: Ana may not hand it over.
	expect((await invite(ana.cookies, maya.id)).status).toBe(403);
	expect((await body(await invite(maya.cookies, maya.id))).code).toBe('bad_request');
	expect((await invite(maya.cookies, 'nobody')).status).toBe(404);
	expect((await invite(maya.cookies, undefined)).status).toBe(400);
	expect((await invite(jar({}), ana.id)).status).toBe(401);
});

test('a hostless invite ends when someone takes host (#5311); the host leaving voids every pending invite', async () => {
	const { app, sent } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	const theo = joined(app, 'Theo');
	// A hostless invite, then someone takes host before it is answered: it ends, its invitee told, and it is not the
	// new host's pending invite.
	const open = (await body(await invite(ana.cookies, theo.id))).data!.invite as { id: string };
	await take({ cookies: maya.cookies } as never);
	expect(app.rooms.invites.inviteById(open.id)?.status).toBe('cancelled');
	expect(app.rooms.invites.pendingInvite(app.activeRoomId, app.now())).toBeNull();
	expect(sent.at(-1)).toEqual([
		theo.id,
		{ t: 'event', e: { kind: 'host.invite-cancelled', id: open.id, reason: 'stale', from: { singerId: ana.id } } }
	]);
	expect((await answer(accept, theo.cookies, open.id)).status).toBe(410);
	expect(app.rooms.host(app.activeRoomId)?.by.singerId).toBe(maya.id);
	// The host leaves: hosting ends, and their pending invite with it.
	const inv = (await body(await invite(maya.cookies, ana.id))).data!.invite as { id: string };
	doLeave(app as unknown as SingersRoomDeps, maya.id);
	expect(app.rooms.host(app.activeRoomId)).toBeNull();
	expect(app.rooms.invites.inviteById(inv.id)?.status).not.toBe('pending');
	expect((await answer(accept, ana.cookies, inv.id)).status).toBe(410);
});

test('an invite to someone who leaves expires', async () => {
	const { app, sent } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	await take({ cookies: maya.cookies } as never);
	const inv = (await body(await invite(maya.cookies, ana.id))).data!.invite as { id: string };
	sent.length = 0;
	doLeave(app as unknown as SingersRoomDeps, ana.id);
	expect(app.rooms.invites.inviteById(inv.id)?.status).toBe('expired');
	expect(app.rooms.host(app.activeRoomId)?.by.singerId).toBe(maya.id);
	// #4941: the host hears it as an invite that ran out (C-23's "didn't answer" toast); the leaver hears nothing.
	expect(sent).toEqual([
		[
			maya.id,
			{ t: 'event', e: { kind: 'host.invite-answer', id: inv.id, answer: 'expired', by: { singerId: ana.id } } }
		]
	]);
});

test('#4941: an invite whose inviter leaves, stops hosting or is released tells the invitee why, once', async () => {
	const { app, sent } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	const stale = (id: string): [string, ServerFrame] => [
		ana.id,
		{ t: 'event', e: { kind: 'host.invite-cancelled', id, reason: 'stale', from: { singerId: maya.id } } }
	];
	const inviteAna = async () => {
		if (!app.rooms.host(app.activeRoomId)) await take({ cookies: maya.cookies } as never);
		const inv = (await body(await invite(maya.cookies, ana.id))).data!.invite as { id: string };
		sent.length = 0;
		return inv.id;
	};
	// Stop being host.
	let id = await inviteAna();
	stopHost(app as unknown as SingersRoomDeps, maya.id);
	expect(app.rooms.invites.inviteById(id)?.status).toBe('cancelled');
	expect(sent).toEqual([stale(id)]);
	// The admin's release.
	id = await inviteAna();
	const admin = jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) });
	await release({ cookies: admin, params: { roomId: app.activeRoomId } } as never);
	expect(sent).toEqual([stale(id)]);
	// The host leaves: only the invitee is told; the timer finds it settled and says nothing more.
	id = await inviteAna();
	doLeave(app as unknown as SingersRoomDeps, maya.id);
	expect(sent).toEqual([stale(id)]);
	expect(app.rooms.invites.settleInvite(id, 'expired')).toBe(false);
});

test('admin release clears the host, its locks and invites, and emits notice.release; admin only', async () => {
	const { app, notices } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	await take({ cookies: maya.cookies } as never);
	app.rooms.setHostLocks(app.activeRoomId, ['skip', 'line']);
	const inv = (await body(await invite(maya.cookies, ana.id))).data!.invite as { id: string };
	const roomId = app.activeRoomId;
	const call = (cookies: unknown, id = roomId) => release({ cookies, params: { roomId: id } } as never);
	// A joined phone, even the host's, is not the admin: 403 admin_only (D-46).
	expect((await call(maya.cookies)).status).toBe(403);
	expect(app.rooms.host(roomId)).not.toBeNull();
	const admin = jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) });
	expect((await call(admin, 'no-such-room')).status).toBe(404);
	const res = await call(admin);
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({ ok: true, data: {} });
	expect(app.rooms.host(roomId)).toBeNull();
	expect(app.rooms.invites.inviteById(inv.id)?.status).toBe('cancelled');
	expect(notices.at(-1)).toMatchObject({ key: 'notice.release', by: { singerId: maya.id } });
	// Nothing to release: a no-op, no second notice.
	const count = notices.length;
	expect((await call(admin)).status).toBe(200);
	expect(notices).toHaveLength(count);
	// Releasing frees the room: anyone may take host again, with nothing locked.
	await take({ cookies: ana.cookies } as never);
	expect(app.rooms.host(roomId)).toMatchObject({ by: { singerId: ana.id }, locks: [] });
});

test('#4740 review: an invite goes only to someone in the room now, never to a singer who left', async () => {
	const { app } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	await take({ cookies: maya.cookies } as never);
	doLeave(app as unknown as SingersRoomDeps, ana.id);
	app.singers.endSession(ana.id);
	expect((await invite(maya.cookies, ana.id)).status).toBe(404);
	expect(app.rooms.invites.pendingInvite(app.activeRoomId, app.now())).toBeNull();
});
