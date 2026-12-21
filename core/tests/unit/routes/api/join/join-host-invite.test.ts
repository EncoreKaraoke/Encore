// D-40 (AR-04) through D-33's join: POST /api/join hands back `me`, and `me.hostInvite` is the pending hand-over to
// THIS person only, so a phone that rejoins re-opens C-25's sheet. Nobody else's `me` carries it. (#2372 review)
import { test, expect, afterEach } from 'bun:test';
import { routeEvent } from '../../../server/http/route-event';
import { POST } from '$routes/api/join/+server';
import { RoomRepository } from '$lib/server/rooms/repository';
import { HOST_INVITE_MS } from '$lib/server/rooms/invite-repository';
import { SingerRepository } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { AuthoritativeState } from '$lib/server/state/store';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { NightLog } from '$lib/server/nights/repository';
import { migratedDb } from '$lib/server/db/test-db';
import type { JoinResult } from '$lib/contract/join';

const APP_KEY = Symbol.for('encore.app');
const NOW = 1_700_000_000_000;

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const active = rooms.ensureActive(1);
	const app = {
		db,
		rooms,
		activeRoomId: active.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		presence: new PresenceTracker(),
		state: new AuthoritativeState(),
		settings: new SettingsRepository(db),
		nights: new NightLog(db),
		now: () => NOW,
		publish: () => {}
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, active };
}
afterEach(() => void delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY]);

function cookieJar() {
	const all: Record<string, string> = {};
	return { get: (k: string) => all[k], set: (k: string, v: string) => void (all[k] = v), delete: () => {} };
}
let n = 0;
function post(body: object, jar: ReturnType<typeof cookieJar>) {
	const url = new URL('http://x/api/join');
	const request = new Request(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', host: 'x' },
		body: JSON.stringify({ opId: `op-${++n}`, ...body })
	});
	return POST(routeEvent({ request, cookies: jar, url, getClientAddress: () => '10.1.0.1' }) as never);
}
const me = async (r: Response) => ((await r.json()) as { data: JoinResult }).data.me;

/** Three phones joined to the room, each with its own session cookie. */
async function threePhones(code: string) {
	const phone = async (name: string, slot: number) => {
		const jar = cookieJar();
		const { singerId } = await me(await post({ code, name, slot }, jar));
		return { jar, id: singerId };
	};
	return { maya: await phone('Maya', 1), ana: await phone('Ana', 2), ben: await phone('Ben', 3) };
}

test('D-40: a rejoin hands the pending host invite back to the person invited, and to nobody else', async () => {
	const { app, active } = installApp();
	const { maya, ana, ben } = await threePhones(active.code);
	app.rooms.takeHost(active.id, maya.id, NOW);
	const invite = app.rooms.invites.invite(active.id, maya.id, maya.id, ana.id, NOW);
	const back = (jar: ReturnType<typeof cookieJar>) => post({ code: active.code, returning: true }, jar);
	expect((await me(await back(ana.jar))).hostInvite).toEqual({
		id: invite.id,
		from: { singerId: maya.id },
		expiresAt: new Date(NOW + HOST_INVITE_MS).toISOString()
	});
	expect((await me(await back(ben.jar))).hostInvite).toBeUndefined();
	expect((await me(await back(maya.jar))).hostInvite).toBeUndefined();
	// Settled, it is gone from the invitee's `me` too.
	app.rooms.invites.settleInvite(invite.id, 'declined');
	expect((await me(await back(ana.jar))).hostInvite).toBeUndefined();
});

test('D-40: a hostless invite rejoined names who sent it, not the invitee', async () => {
	const { app, active } = installApp();
	const { maya, ana } = await threePhones(active.code);
	app.rooms.invites.invite(active.id, null, maya.id, ana.id, NOW);
	const mine = (await me(await post({ code: active.code, returning: true }, ana.jar))).hostInvite;
	expect(mine?.from).toEqual({ singerId: maya.id });
});
