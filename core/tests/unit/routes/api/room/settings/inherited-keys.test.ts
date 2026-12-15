// #3819: a patch key that names an Object.prototype member is an unknown key (400 with detail.field), not a 500 or a
// false 200; the same holds for a field inside a group.
import { test, expect, afterEach } from 'bun:test';
import { PUT } from '$routes/api/room/settings/+server';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import type { ApiError } from '$lib/contract';
import { routeEvent } from '../../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ROOM = 'active-room';

function installApp() {
	const published: unknown[] = [];
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = {
		singers: { bySessionToken: () => ({ id: 's1', roomId: ROOM }) },
		rooms: { host: () => null },
		now: () => 0,
		settings: new SettingsRepository(seedRows(migratedDb(), { rooms: [ROOM] })),
		activeRoomId: ROOM,
		nights: { closedAt: () => null },
		publish: (e: unknown) => published.push(e),
		checks: { soundUntested: () => {}, refresh: async () => [] }
	};
	return { published };
}

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

function put(raw: string) {
	const url = new URL('http://x/api/room/settings');
	const request = new Request(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: raw });
	return PUT(routeEvent({ request, cookies: { get: () => 'token' }, url }) as never);
}

async function field(res: Response) {
	return [res.status, ((await res.json()) as ApiError).detail?.field];
}

test('a `__proto__` key is a 400 naming the field', async () => {
	const { published } = installApp();
	expect(await field(await put('{"patch":{"__proto__":{}}}'))).toEqual([400, '__proto__']);
	expect(published).toHaveLength(0);
});

test('an inherited Object.prototype name is not a writable key', async () => {
	for (const key of ['constructor', 'valueOf', 'toString', 'hasOwnProperty']) {
		const { published } = installApp();
		expect([key, ...(await field(await put(JSON.stringify({ patch: { [key]: 1 } }))))]).toEqual([key, 400, key]);
		expect(published).toHaveLength(0);
	}
});

test('an inherited name inside a group is ignored like any unknown field, not a 500', async () => {
	installApp();
	const res = await put('{"patch":{"tvLyrics":{"__proto__":{},"constructor":1,"size":"huge"}}}');
	expect(res.status).toBe(200);
	expect(((await res.json()) as { data: { tvLyrics: { size: string } } }).data.tvLyrics.size).toBe('huge');
});
