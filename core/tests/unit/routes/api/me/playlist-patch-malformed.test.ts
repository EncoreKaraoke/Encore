// #3821: PATCH /api/me/playlists/{id} refuses a body that is not JSON, or not an object, with a 400; `{}` stays a no-op.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { Playlists } from '$lib/server/playlists/repository';
import { PendingDeletes } from '$lib/server/media/library-manage';
import { PATCH as patchPlaylist } from '$routes/api/me/playlists/[id]/+server';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;
const OWNER = { singerId: 's1', personId: null };

function installApp() {
	const db = seedRows(migratedDb(), { participants: ['s1'], room: 'r1' });
	const playlists = new Playlists(db);
	const row = playlists.create(OWNER, 'Road trip', T0);
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = {
		db,
		playlists,
		singers: { bySessionToken: () => ({ id: 's1', personId: null, roomId: 'r1' }) },
		mediaById: new Map(),
		pendingDeletes: new PendingDeletes(() => {}),
		state: { entries: [] },
		jobs: { songFailed: () => false },
		now: () => T0
	};
	return { row, playlists };
}
afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

function patch(id: string, raw: string) {
	const url = new URL(`http://x/api/me/playlists/${id}`);
	const request = new Request(url, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: raw });
	return patchPlaylist(
		routeEvent({ request, url, params: { id }, cookies: { get: () => 'tok', set: () => {} } }) as never
	);
}

test('a well-formed rename saves, and `{}` is a 200 no-op', async () => {
	const { row, playlists } = installApp();
	expect((await patch(row.id, '{}')).status).toBe(200);
	expect((await patch(row.id, JSON.stringify({ name: 'Car' }))).status).toBe(200);
	expect(playlists.get(OWNER, row.id)?.name).toBe('Car');
});

test('a body that is not JSON, or not an object, is 400 and renames nothing', async () => {
	const { row, playlists } = installApp();
	for (const raw of ['{"name": "Car"', '["Car"]', 'null'])
		expect([raw, (await patch(row.id, raw)).status]).toEqual([raw, 400]);
	expect(playlists.get(OWNER, row.id)?.name).toBe('Road trip');
});
