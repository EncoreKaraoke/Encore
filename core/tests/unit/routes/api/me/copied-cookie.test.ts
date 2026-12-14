// A copied singer cookie is not the person (#1232 review, round 2): once the owner's device token has rotated, the
// copy reads and deletes none of the person's nights or playlists, even while it holds a live socket.
import { test, expect, afterEach } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository, DEVICE_COOKIE } from '$lib/server/people/repository';
import { NightLog } from '$lib/server/nights/repository';
import { Playlists } from '$lib/server/playlists/repository';
import { createSigner } from '$lib/server/signed-token';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { resolveCaller } from '$lib/server/http/caller';
import { POST as joinPost } from '$routes/api/join/+server';
import { joinBody } from '$test';
import { GET as listNights } from '$routes/api/me/nights/+server';
import { DELETE as deleteNights } from '$routes/api/me/history/+server';
import { GET as listPlaylists, POST as createPlaylist } from '$routes/api/me/playlists/+server';
import { DELETE as deletePlaylist } from '$routes/api/me/playlists/[id]/+server';
import { GET as exportMine } from '$routes/api/me/export/+server';
import { EMPTY_SONG_PROFILE, type Media } from '$lib/contract';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;

const song: Media = {
	id: 'm1',
	source: 'youtube',
	sourceRef: 'ref-m1',
	title: 'Song m1',
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/m1-instrumental.flac',
	songProfile: EMPTY_SONG_PROFILE
};

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	const app = {
		db,
		checks: { phoneJoined: async () => {} },
		rooms,
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		nights: new NightLog(db),
		playlists: new Playlists(db),
		signer: createSigner(),
		pendingDeletes: new Set<string>(),
		settings: new SettingsRepository(db),
		state: new AuthoritativeState(),
		presence: new PresenceTracker(),
		mediaById: new Map([['m1', song]]),
		publish: () => {},
		outbox: quietOutbox(),
		clock: T0,
		now: () => app.clock
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return app;
}
afterEach(() => void delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY]);

const jar = (init: Record<string, string> = {}) => {
	const values = new Map(Object.entries(init));
	return {
		values,
		get: (n: string) => values.get(n),
		set: (n: string, v: string) => void values.set(n, v),
		delete: (n: string) => void values.delete(n)
	};
};
const ev = (method: string, path: string, cookies: ReturnType<typeof jar>, body?: unknown, params = {}) => {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method,
		headers: { host: '192.168.1.20:3000', origin: ORIGIN, 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	return routeEvent({
		request,
		url,
		cookies,
		params,
		route: { id: path },
		getClientAddress: () => '192.168.1.50'
	}) as never;
};

test("a copied singer cookie, kept online, reaches none of the person's nights or saves after the owner returns", async () => {
	const app = installApp();
	const theo = app.people.create('Theo', 1, T0);
	const owner = jar({ [DEVICE_COOKIE]: theo.token });
	const code = app.rooms.byId(app.activeRoomId)!.code;
	expect((await joinPost(ev('POST', '/api/join', owner, joinBody(code, { returning: true })))).status).toBe(200);
	const thief = jar(Object.fromEntries(owner.values));
	const copied = app.singers.bySessionToken(thief.get(SESSION_COOKIE))!;
	// The thief holds a live socket on the copied night; the owner's rotating return ends it anyway (#1250).
	app.presence.connect(copied.id);
	owner.delete(SESSION_COOKIE);
	// D-33: a return carries no name; the person comes from the device cookie alone.
	const back = await joinPost(ev('POST', '/api/join', owner, joinBody(code, { returning: true })));
	expect(back.status).toBe(200);
	const tonight = app.singers.bySessionToken(owner.get(SESSION_COOKIE))!;
	app.clock += 3 * 60_000;
	// Past the rotation grace, the thief's copy no longer proves the person.
	const thiefCaller = resolveCaller(app as never, {
		cookies: thief,
		request: new Request(ORIGIN),
		url: new URL(ORIGIN)
	});
	expect(thiefCaller.person).toBeUndefined();

	app.nights.record(
		{
			roomId: app.activeRoomId,
			singerId: tonight.id,
			personId: theo.person.id,
			mediaId: 'm1',
			entryId: 'e-tonight',
			startedAt: T0,
			endedAt: T0 + 1000,
			end: 'finished',
			keyShift: 0,
			guideLevel: null
		},
		{ keyChanges: 0, cheerers: new Map() }
	);
	const made = await createPlaylist(ev('POST', '/api/me/playlists', owner, { name: 'Belters' }));
	expect(made.status).toBe(200);
	const { id } = ((await made.json()) as { data: { id: string } }).data;
	const theirs = { singerId: tonight.id, personId: theo.person.id };

	// The owner's return ended the thief's night outright (#1250), so every history route refuses it.
	for (const res of [
		await listNights(ev('GET', '/api/me/nights', thief)),
		await listPlaylists(ev('GET', '/api/me/playlists', thief)),
		await deleteNights(ev('DELETE', '/api/me/history', thief)),
		await deletePlaylist(ev('DELETE', `/api/me/playlists/${id}`, thief, undefined, { id })),
		await exportMine(ev('GET', '/api/me/export', thief))
	])
		expect(res.status).toBe(401);
	expect(app.nights.nightsFor(theirs)).toHaveLength(1);
	expect(app.playlists.listFor(theirs)).toHaveLength(1);
});
