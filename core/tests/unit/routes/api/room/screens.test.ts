// ENC-API-141 (D-41) over ENC-API-070 (D-28): /api/room/screens… — the list anyone joined reads, every change the
// `screens` room control; a removal keeps the row and its restore works all night; resync and the invite.
import { test, expect, afterEach } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { migratedDb } from '$lib/server/db/test-db';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { createSigner } from '$lib/server/signed-token';
import type { ScreensControl } from '$lib/server/rooms/tv-screens';
import type { Screen } from '$lib/contract/screens';
import type { RoomNotice } from '$lib/contract/socket';
import { GET as listRoute } from '$routes/api/room/screens/+server';
import { DELETE, PATCH } from '$routes/api/room/screens/[id]/+server';
import { POST as restore } from '$routes/api/room/screens/[id]/restore/+server';
import { POST as resync } from '$routes/api/room/screens/[id]/resync/+server';
import { POST as invite } from '$routes/api/room/screens/invite/+server';
import { POST as makeTv } from '$routes/api/room/screens/[id]/make-tv/+server';
import { POST as reload } from '$routes/api/room/screens/[id]/reload/+server';
import { hooked, routeEvent } from '../../../server/http/route-event';

const GET = hooked(listRoute);

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;

const row = (id: string, over: Partial<Screen> = {}): Screen => ({
	id,
	name: null,
	main: false,
	shows: 'all',
	sync: 'ok',
	status: 'ok',
	joinedAt: new Date(T0).toISOString(),
	...over
});

/** A fake of the TV channel's control, over D-41 rows: `tv` holds the seat, `kitchen` is a copy, `hall` is down. */
function installApp() {
	const db = migratedDb();
	const rows = new Map<string, Screen>([
		['tv', row('tv', { main: true })],
		['kitchen', row('kitchen')],
		['hall', row('hall', { status: 'not-connected' })]
	]);
	const log: string[] = [];
	const set = (id: string, over: Partial<Screen>) => rows.set(id, { ...rows.get(id)!, ...over });
	const screens: ScreensControl = {
		list: () => [],
		screens: () => [...rows.values()],
		midSong: () => false,
		rename: (id, name) => (log.push(`rename ${id} ${name}`), rows.has(id) && (set(id, { name }), true)),
		remove: (id, by) => {
			if (!rows.has(id)) return 'unknown';
			if (rows.get(id)!.main) return 'is-tv';
			log.push(`remove ${id}`);
			set(id, { status: 'removed', ...(by ? { removedBy: by } : {}) });
			return 'ok';
		},
		restore: (id) => {
			if (!rows.has(id)) return 'unknown';
			if (rows.get(id)!.status !== 'removed') return 'not-removed';
			log.push(`restore ${id}`);
			const { removedBy: _by, ...rest } = rows.get(id)!;
			void _by;
			rows.set(id, { ...rest, status: 'ok' });
			return 'ok';
		},
		resync: (id) => {
			if (!rows.has(id)) return 'unknown';
			if (rows.get(id)!.status !== 'ok') return 'down';
			log.push(`resync ${id}`);
			set(id, { sync: 'syncing' });
			return 'ok';
		},
		reload: (id) => (log.push(`reload ${id}`), rows.has(id) ? 'sent' : 'unknown'),
		makeTv: (id) => (log.push(`tv ${id}`), !rows.has(id) ? 'unknown' : id === 'kitchen' ? 'ok' : 'mid-song'),
		setShow: (id, show) => (
			log.push(`show ${id} ${show}`),
			rows.has(id) ? (set(id, { shows: show }), 'ok') : 'unknown'
		),
		audio: () => null,
		chime: () => 'no-tv'
	};
	const rooms = new RoomRepository(db);
	const notices: RoomNotice[] = [];
	const app = {
		db,
		hostKey: new HostKey(new KeySessions(db), 'correct-horse-battery-staple-screens'),
		singers: new SingerRepository(db),
		rooms,
		activeRoomId: rooms.create(T0).id,
		nights: { closedAt: () => null },
		screens,
		signer: createSigner(undefined, () => T0),
		outbox: { ...quietOutbox(), roomChanged: (...n: RoomNotice[]) => void notices.push(...n) },
		now: () => T0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	// A phone joined to the room, which has no opt-in host: every screen change is theirs (D-02).
	const maya = joined(app, 'Maya');
	return { app, rows, log, notices, cookies: maya.cookies, mayaId: maya.id };
}

function joined(app: { singers: SingerRepository; activeRoomId: string }, name: string) {
	const s = app.singers.create(name, 1, T0, app.activeRoomId);
	const cookies = {
		get: (n: string) => (n === SESSION_COOKIE ? s.sessionToken : undefined),
		set: () => {},
		delete: () => {}
	};
	return { id: s.id, cookies };
}

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

type Handler = typeof PATCH;
const call = (handler: Handler, cookies: unknown, id: string, body?: unknown) =>
	handler(
		routeEvent({
			request: new Request(`http://192.168.1.20:3000/api/room/screens/${id}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body ?? {})
			}),
			url: new URL(`http://192.168.1.20:3000/api/room/screens/${id}`),
			cookies,
			params: { id }
		}) as never
	) as Promise<Response>;
const json = async (res: Response) => (await res.json()) as { ok: boolean; data?: unknown; code?: string };

test('GET is the D-41 rows, for anyone joined', async () => {
	const { cookies } = installApp();
	const res = await GET({ cookies } as never);
	expect(res.status).toBe(200);
	const body = (await res.json()) as { ok: true; data: Screen[] };
	expect(body.data.map((s) => [s.id, s.main, s.status])).toEqual([
		['tv', true, 'ok'],
		['kitchen', false, 'ok'],
		['hall', false, 'not-connected']
	]);
});

test('DELETE takes a screen out: the row stays as removed naming who, an undo comes back, the room hears it', async () => {
	const { cookies, rows, notices, mayaId } = installApp();
	rows.set('kitchen', { ...rows.get('kitchen')!, name: 'Kitchen' });
	const res = await call(DELETE, cookies, 'kitchen');
	expect(res.status).toBe(200);
	expect((await json(res)).data).toEqual({ undo: expect.any(String) });
	expect(rows.get('kitchen')).toMatchObject({ status: 'removed', removedBy: { singerId: mayaId } });
	expect(notices).toMatchObject([{ key: 'notice.screen', by: { singerId: mayaId }, what: 'remove', name: 'Kitchen' }]);
});

test('restore lets a removed screen back in, with or without the undo, all night; a live screen is 409 stale', async () => {
	const { cookies, rows, notices } = installApp();
	const { data } = (await json(await call(DELETE, cookies, 'kitchen'))) as { data: { undo: string } };
	const back = await call(restore, cookies, 'kitchen', { undo: data.undo });
	expect(back.status).toBe(200);
	expect((await json(back)).data).toMatchObject({ id: 'kitchen', status: 'ok' });
	expect(rows.get('kitchen')).not.toHaveProperty('removedBy');
	// With no undo at all, hours later: restore has no expiry (D-41).
	await call(DELETE, cookies, 'kitchen');
	expect((await call(restore, cookies, 'kitchen')).status).toBe(200);
	expect(notices.map((n) => n.what)).toEqual(['remove', 'restore', 'remove', 'restore']);
	const live = await call(restore, cookies, 'kitchen');
	expect(live.status).toBe(409);
	expect((await json(live)).code).toBe('stale');
	expect((await call(restore, cookies, 'kitchen', { undo: 7 })).status).toBe(400);
	expect((await call(restore, cookies, 'nope')).status).toBe(404);
});

test('the main TV cannot be removed (409 stale), and an unknown screen is 404', async () => {
	const { cookies, log } = installApp();
	const tv = await call(DELETE, cookies, 'tv');
	expect(tv.status).toBe(409);
	expect((await json(tv)).code).toBe('stale');
	expect((await call(DELETE, cookies, 'nope')).status).toBe(404);
	expect(log).toEqual([]);
});

test('PATCH renames (trimmed, at most 24) and sets what a screen shows, answering the Screen; bad bodies are 400', async () => {
	const { cookies, log } = installApp();
	const both = await call(PATCH, cookies, 'kitchen', { name: ' Den ', shows: 'words' });
	expect(both.status).toBe(200);
	expect((await json(both)).data).toMatchObject({ id: 'kitchen', name: 'Den', shows: 'words' });
	expect((await call(PATCH, cookies, 'kitchen', { name: 'x'.repeat(24) })).status).toBe(200);
	expect(log).toEqual(['rename kitchen Den', 'show kitchen words', `rename kitchen ${'x'.repeat(24)}`]);
	// The main TV shows everything.
	const tv = await call(PATCH, cookies, 'tv', { shows: 'board' });
	expect(tv.status).toBe(409);
	for (const body of [
		{},
		{ name: '' },
		{ name: 'x'.repeat(25) },
		{ name: 3 },
		{ shows: 'lyrics' },
		{ shows: 'everything' }
	])
		expect((await call(PATCH, cookies, 'kitchen', body)).status, JSON.stringify(body)).toBe(400);
	expect((await call(PATCH, cookies, 'nope', { name: 'Den' })).status).toBe(404);
	expect(log).toHaveLength(3);
});

test('resync sets syncing and answers the Screen; a screen whose socket is down is 409 stale', async () => {
	const { cookies } = installApp();
	const res = await call(resync, cookies, 'kitchen');
	expect(res.status).toBe(200);
	expect((await json(res)).data).toMatchObject({ id: 'kitchen', sync: 'syncing' });
	const down = await call(resync, cookies, 'hall');
	expect(down.status).toBe(409);
	expect((await json(down)).code).toBe('stale');
	expect((await call(resync, cookies, 'nope')).status).toBe(404);
});

test("invite answers the room's screen-join URL, a TV-n caption and a 10-minute expiry", async () => {
	const { cookies, app } = installApp();
	const code = app.rooms.byId(app.activeRoomId)!.code;
	const res = await call(invite, cookies, 'invite');
	expect(res.status).toBe(200);
	expect((await json(res)).data).toEqual({
		code: 'TV-4',
		url: `http://192.168.1.20:3000/tv?room=${encodeURIComponent(code)}`,
		expiresAt: new Date(T0 + 10 * 60_000).toISOString()
	});
});

test('reload reaches the screen named; one the room has not seen is 404', async () => {
	const { cookies, log } = installApp();
	expect((await call(reload, cookies, 'kitchen')).status).toBe(200);
	const gone = await call(reload, cookies, 'gone');
	expect(gone.status).toBe(404);
	expect(await gone.json()).toEqual({ ok: false, code: 'not_found', retryable: false });
	expect(log).toEqual(['reload kitchen', 'reload gone']);
});

test('make-tv answers the API envelope: 404 not_found for an unknown screen, 409 stale with the reason', async () => {
	const { cookies } = installApp();
	const gone = await call(makeTv, cookies, 'gone');
	expect(gone.status).toBe(404);
	expect(await gone.json()).toEqual({ ok: false, code: 'not_found', retryable: false });
	const busy = await call(makeTv, cookies, 'hall');
	expect(busy.status).toBe(409);
	expect(await busy.json()).toEqual({ ok: false, code: 'stale', retryable: false, detail: { reason: 'mid-song' } });
});

test('nobody unjoined may read or act on a screen, and an admin session alone is not joined (API-07)', async () => {
	const { app, log } = installApp();
	const nobody = { get: () => undefined, set: () => {}, delete: () => {} };
	for (const handler of [PATCH, DELETE, restore, resync, invite] as Handler[]) {
		const res = await call(handler, nobody, 'kitchen', { name: 'Den' });
		expect(res.status).toBe(401);
		expect(await res.json()).toMatchObject({ ok: false, code: 'not_joined' });
	}
	expect((await GET({ cookies: nobody } as never)).status).toBe(401);
	const admin = {
		get: (n: string) => (n === ADMIN_COOKIE ? app.hostKey.open(T0) : undefined),
		set: () => {},
		delete: () => {}
	};
	expect((await call(DELETE, admin, 'kitchen')).status).toBe(401);
	expect((await GET({ cookies: admin } as never)).status).toBe(401);
	expect(log).toEqual([]);
});

test('with `screens` locked, a guest gets 403 locked naming the host on every change; reading still works', async () => {
	const { app, log, cookies, mayaId } = installApp();
	app.rooms.takeHost(app.activeRoomId, mayaId, T0);
	app.rooms.setHostLocks(app.activeRoomId, ['screens']);
	const guest = joined(app, 'Ana').cookies;
	for (const [handler, body] of [
		[PATCH, { name: 'Den' }],
		[PATCH, { shows: 'words' }],
		[DELETE, undefined],
		[restore, undefined],
		[resync, undefined],
		[invite, undefined],
		[makeTv, undefined],
		[reload, undefined]
	] as [Handler, unknown][]) {
		const res = await call(handler, guest, 'kitchen', body);
		expect(res.status).toBe(403);
		expect(await res.json()).toEqual({ ok: false, code: 'locked', retryable: false, detail: { host: mayaId } });
	}
	expect(log).toEqual([]);
	expect((await GET({ cookies: guest } as never)).status).toBe(200);
	expect((await call(makeTv, cookies, 'kitchen')).status).toBe(200);
	expect(log).toEqual(['tv kitchen']);
});
