// #4569: GET /api/audit/{id} answers a joined guest with the catalog row, anyone unjoined 401, and another singer's
// waiting Surprise as an unknown song, to the admin too.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { GET } from '$routes/api/audit/[mediaId]/+server';
import type { Media } from '$lib/contract';
import { routeEvent } from '../../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;
afterEach(() => void delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY]);

const song = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: `ref-${id}`,
	title: `Song ${id}`,
	durationSec: 200,
	stemStatus: 'ready'
});

function installApp() {
	const db = migratedDb();
	const room = new RoomRepository(db).ensureActive(T0);
	const app = {
		db,
		activeRoomId: room.id,
		nights: { closedAt: () => null },
		singers: new SingerRepository(db),
		hostKey: new HostKey(new KeySessions(db), 'correct-horse-battery-staple-admin'),
		people: { byDevice: () => null },
		attempts: { byMedia: () => [] },
		mediaById: new Map(['m1', 'm2'].map((id) => [id, song(id)])),
		media: { byId: () => null },
		playLog: { forMedia: () => [] },
		state: { entries: [] as Record<string, unknown>[] },
		now: () => T0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return app;
}

const jar = (values: Record<string, string>) => ({ get: (n: string) => values[n] });
const status = async (cookies: ReturnType<typeof jar>, mediaId: string) => {
	try {
		return (await GET(routeEvent({ params: { mediaId }, cookies }) as never)).status;
	} catch (e) {
		// SvelteKit's error() throws an HttpError.
		return (e as { status: number }).status;
	}
};

test('a joined guest gets the row, anyone unjoined 401; a waiting Surprise is unknown to all but its singer', async () => {
	const app = installApp();
	const ana = app.singers.create('Ana', 1, T0, app.activeRoomId);
	const theo = app.singers.create('Theo', 2, T0, app.activeRoomId);
	const admin = jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) });
	const guest = (s: { sessionToken: string }) => jar({ [SESSION_COOKIE]: s.sessionToken });

	expect(await status(jar({}), 'm1')).toBe(401);
	expect(await status(jar({ [SESSION_COOKIE]: 'forged' }), 'm1')).toBe(401);
	expect(await status(guest(ana), 'm1')).toBe(200);

	app.state.entries.push({ id: 'e-1', singerId: theo.id, mediaId: 'm1', status: 'queued', surprise: true });
	expect(await status(guest(ana), 'm1')).toBe(404);
	expect(await status(admin, 'm1')).toBe(404);
	expect(await status(guest(theo), 'm1')).toBe(200);
	expect(await status(guest(ana), 'm2')).toBe(200);
});

test('#4569, #4663: a session from another room is not joined here, so it gets 401', async () => {
	const app = installApp();
	const before = new RoomRepository(app.db).create(T0);
	const old = app.singers.create('Theo', 2, T0, before.id);
	expect(await status(jar({ [SESSION_COOKIE]: old.sessionToken }), 'm1')).toBe(401);
});
