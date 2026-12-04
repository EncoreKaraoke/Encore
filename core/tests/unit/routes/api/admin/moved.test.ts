// ENC-API-016 (D-03): today's admin endpoints moved in place under /api/admin/*. The old paths are gone (no alias,
// no redirect), the global settings write is split by field group, and a moved route answers an ApiError.
import { test, expect, afterEach } from 'bun:test';
import { existsSync } from 'node:fs';
import { at } from '$test';
import { migratedDb } from '$lib/server/db/test-db';
import { ADMIN_COOKIE, HostKey } from '$lib/server/host-key';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { DEFAULT_GLOBAL_SETTINGS } from '$lib/contract';
import { GLOBAL_SETTINGS_GROUPS } from '$lib/settings-groups';
import * as settingsRoute from '$routes/api/settings/+server';
import { PUT as putNetwork } from '$routes/api/admin/network/+server';
import { PUT as putRules } from '$routes/api/admin/rules/+server';
import { PUT as putProfile } from '$routes/api/admin/profile/+server';
import { POST as keep } from '$routes/api/admin/library/keep/+server';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;

function installApp() {
	const db = migratedDb();
	const published: unknown[] = [];
	const app = {
		db,
		hostKey: new HostKey(db, 'correct-horse-battery-staple-moved'),
		settings: new SettingsRepository(db),
		people: { byDevice: () => null },
		mediaById: new Map(),
		activeRoomId: 'room-1',
		publish: (e: unknown) => void published.push(e),
		now: () => T0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, published, admin: cookies({ [ADMIN_COOKIE]: app.hostKey.open(T0) }) };
}

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

const cookies = (values: Record<string, string>) => ({ get: (n: string) => values[n], set() {}, delete() {} });

function event(path: string, jar: ReturnType<typeof cookies>, body: unknown) {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method: 'PUT',
		headers: { host: '192.168.1.20:3000', 'content-type': 'application/json' },
		body: typeof body === 'string' ? body : JSON.stringify(body)
	});
	return { request, url, cookies: jar, params: {}, route: { id: path } } as never;
}

test('D-03 the old admin paths are deleted, with no alias left behind', () => {
	for (const old of [
		'src/routes/api/host/+server.ts',
		'src/routes/api/host/people',
		'src/routes/api/admin/accounts/merge',
		'src/routes/api/account/admin',
		'src/routes/api/library/manage',
		'src/routes/api/library/sizes',
		'src/routes/api/library/same-song',
		'src/routes/api/delete-media',
		'src/routes/api/lyrics-edit',
		'src/routes/api/lyrics-reselect'
	])
		expect(existsSync(at(old)), old).toBe(false);
	// GET /api/settings stays (every phone reads it); its global write moved.
	expect(Object.keys(settingsRoute)).toEqual(['GET']);
});

test('D-03 every global setting belongs to exactly one /api/admin/{group}', () => {
	const fields: string[] = Object.values(GLOBAL_SETTINGS_GROUPS).flat();
	expect([...fields].sort()).toEqual(Object.keys(DEFAULT_GLOBAL_SETTINGS).sort());
	expect(new Set(fields).size).toBe(fields.length);
});

test('D-03 each group route writes its own fields, broadcasts, and returns the effective settings', async () => {
	const { app, published, admin } = installApp();
	const net = await putNetwork(event('/api/admin/network', admin, { joinOrigin: 'http://192.168.1.20:3000' }));
	expect(net.status).toBe(200);
	expect(((await net.json()) as { global: { joinOrigin: string } }).global.joinOrigin).toBe('http://192.168.1.20:3000');
	expect((await putRules(event('/api/admin/rules', admin, { maxProcessesPerSinger: 3 }))).status).toBe(200);
	expect((await putProfile(event('/api/admin/profile', admin, { syncMode: 'lines' }))).status).toBe(200);
	expect(app.settings.getGlobal()).toMatchObject({
		joinOrigin: 'http://192.168.1.20:3000',
		maxProcessesPerSinger: 3,
		syncMode: 'lines'
	});
	expect(published).toHaveLength(3);
	expect(published.every((e) => (e as { type: string }).type === 'settings:changed')).toBe(true);
});

test("D-03 a group route refuses another group's field, a non-object body and bad JSON, writing nothing", async () => {
	const { app, admin } = installApp();
	const stray = await putRules(event('/api/admin/rules', admin, { maxProcessesPerSinger: 3, joinOrigin: 'http://x' }));
	expect(stray.status).toBe(400);
	expect(await stray.json()).toEqual({
		ok: false,
		code: 'bad_request',
		retryable: false,
		detail: { message: 'not a rules setting: joinOrigin' }
	});
	for (const body of ['null', '[1,2]', 'not-json'])
		expect((await putProfile(event('/api/admin/profile', admin, body))).status, body).toBe(400);
	expect(app.settings.getGlobal()).toEqual(DEFAULT_GLOBAL_SETTINGS);
});

test("D-03 a moved route's error is an ApiError, keeping the old sentence in detail.message", async () => {
	const { admin } = installApp();
	const res = await keep(event('/api/admin/library/keep', admin, { mediaId: 'm1' }));
	expect(res.status).toBe(400);
	expect(await res.json()).toEqual({
		ok: false,
		code: 'bad_request',
		retryable: false,
		detail: { message: 'keep must be true or false' }
	});
});

test('D-46, R7: with ENCORE_MAX_PHONES set, maxPhones is read-only (403 forbidden, detail.env); other rules still write', async () => {
	const env = process.env.ENCORE_MAX_PHONES;
	try {
		const { app, admin } = installApp();
		process.env.ENCORE_MAX_PHONES = '12';
		const refused = await putRules(event('/api/admin/rules', admin, { maxPhones: 8 }));
		expect(refused.status).toBe(403);
		expect(await refused.json()).toMatchObject({ code: 'forbidden', detail: { env: 'ENCORE_MAX_PHONES' } });
		expect(app.settings.getGlobal().maxPhones).toBe(20);
		expect((await putRules(event('/api/admin/rules', admin, { maxProcessesPerSinger: 2 }))).status).toBe(200);
		delete process.env.ENCORE_MAX_PHONES;
		expect((await putRules(event('/api/admin/rules', admin, { maxPhones: 8 }))).status).toBe(200);
		expect(app.settings.getGlobal().maxPhones).toBe(8);
	} finally {
		if (env === undefined) delete process.env.ENCORE_MAX_PHONES;
		else process.env.ENCORE_MAX_PHONES = env;
	}
});
