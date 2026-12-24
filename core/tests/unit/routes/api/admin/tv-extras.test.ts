// D-48 over HTTP (A-25): GET and PUT /api/admin/tv-extras, each error, and what the admin channel shows for them.
import { test, expect, afterEach } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { ADMIN_COOKIE, HostKey } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { TvExtras, withScreens } from '$lib/server/tv-extras';
import { needsYouOf } from '$lib/server/admin/snapshot';
import { adminDeltas, seenOf } from '$lib/server/ws/admin';
import { handle } from '$routes/../hooks.server';
import { GET as list } from '$routes/api/admin/tv-extras/+server';
import { PUT as put } from '$routes/api/admin/tv-extras/[key]/+server';
import type { AdminSnapshot } from '$lib/contract';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;
const KEY = 'correct-horse-battery-staple-admin-door';
const PATH = '/api/admin/tv-extras';

function installApp() {
	const db = migratedDb();
	const room = new RoomRepository(db).ensureActive(T0);
	const settings = new SettingsRepository(db);
	const app = {
		db,
		activeRoomId: room.id,
		settings,
		tvExtras: new TvExtras(settings),
		hostKey: new HostKey(new KeySessions(db), KEY),
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		outbox: quietOutbox(),
		now: () => T0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return app;
}
type App = ReturnType<typeof installApp>;
afterEach(() => void delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY]);

type Jar = { get: (n: string) => string | undefined; set: () => void; delete: () => void };
const jar = (values: Record<string, string> = {}): Jar => ({ get: (n) => values[n], set: () => {}, delete: () => {} });
const admin = (app: App) => jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) });
const guest = (app: App) => jar({ [SESSION_COOKIE]: app.singers.create('Theo', 1, T0, app.activeRoomId).sessionToken });

function event(cookies: Jar, path: string, method = 'GET', body?: unknown, route = path, params = {}) {
	const url = new URL(path, 'http://192.168.1.20:3000');
	const headers: Record<string, string> = { host: url.host };
	if (body !== undefined) headers['content-type'] = 'application/json';
	const request = new Request(url, {
		method,
		headers,
		body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
	});
	return routeEvent({
		request,
		url,
		cookies,
		params,
		getClientAddress: () => '10.1.0.9',
		route: { id: route },
		locals: {}
	}) as never;
}
const putKey = (cookies: Jar, key: string, body: unknown) =>
	put(event(cookies, `${PATH}/${key}`, 'PUT', body, `${PATH}/[key]`, { key }));
type Answer = { status: number; code?: string; rev?: number; data?: any };
const json = async (r: Response): Promise<Answer> => ({ status: r.status, ...((await r.json()) as object) });

test('GET: the six defs in order and a fresh box at their defaults; an unlisted def is never in the state', async () => {
	const app = installApp();
	const r = await json(await list(event(admin(app), PATH)));
	expect(r.status).toBe(200);
	expect(r.data.defs.map((d: { key: string }) => d.key)).toEqual([
		'beat-visualizer',
		'glow-flicker',
		'dense-cheers',
		'hype-meter',
		'phase-crossfade',
		'music-video-bg'
	]);
	const unlisted = r.data.defs.filter((d: { listed: boolean }) => !d.listed).map((d: { key: string }) => d.key);
	expect(unlisted).toEqual(['dense-cheers', 'hype-meter', 'music-video-bg']);
	const listed = r.data.state.map((s: { key: string }) => s.key);
	expect(listed).toEqual(['beat-visualizer', 'glow-flicker', 'phase-crossfade']);
	// A-25 §7: no auto-off names a screen, and this app has none on it.
	expect(r.data.screens).toEqual([]);
	expect(r.data.connected).toBe(0);
	// Each at its own default (TV-67: a graduated extra is on until the admin switches it), so a graduation changes
	// only the catalogue.
	const on = new Map(r.data.defs.map((d: { key: string; default: boolean }) => [d.key, d.default]));
	for (const s of r.data.state as { key: string; status: string }[])
		expect(s.status, s.key).toBe(on.get(s.key) ? 'on' : 'off');
});

test('PUT on sets `on` and clears an auto-off; off sets `off` and clears it too', async () => {
	const app = installApp();
	const a = admin(app);
	expect(await json(await putKey(a, 'glow-flicker', { enabled: true }))).toMatchObject({
		status: 200,
		data: { state: { key: 'glow-flicker', enabled: true, status: 'on' } }
	});
	app.tvExtras.reportOff('tv-1', { key: 'glow-flicker', reason: 'fps', medianFps: 40, longFrames: 0 }, T0);
	expect(app.tvExtras.state().find((s) => s.key === 'glow-flicker')?.status).toBe('auto-off');
	const back = await json(await putKey(a, 'glow-flicker', { enabled: true }));
	// A-25 §5: the reply carries when it went on, for the row's "On since {time}.".
	expect(back.data.state).toEqual({
		key: 'glow-flicker',
		enabled: true,
		status: 'on',
		onSince: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/)
	});
	expect(back.rev).toBe(app.tvExtras.rev);
	app.tvExtras.reportOff('tv-1', { key: 'glow-flicker', reason: 'fps', medianFps: 40, longFrames: 0 }, T0);
	expect((await json(await putKey(a, 'glow-flicker', { enabled: false }))).data.state).toEqual({
		key: 'glow-flicker',
		enabled: false,
		status: 'off'
	});
});

test('errors: a bad body is 400, an unknown key 404, an unlisted one 403 (A-25-AT-07), a failed write 500', async () => {
	const app = installApp();
	const a = admin(app);
	for (const body of [{}, { enabled: 'yes' }, { enabled: true, extra: 1 }, 'not json'])
		expect((await putKey(a, 'glow-flicker', body)).status, JSON.stringify(body)).toBe(400);
	expect(await json(await putKey(a, 'nope', { enabled: true }))).toMatchObject({ status: 404, code: 'not_found' });
	expect(await json(await putKey(a, 'music-video-bg', { enabled: true }))).toMatchObject({
		status: 403,
		code: 'forbidden'
	});
	expect(app.tvExtras.state().map((s) => s.key)).not.toContain('music-video-bg');
	app.tvExtras = new TvExtras({
		getTvExtrasColumn: () => null,
		setBanColumn: () => {
			throw new Error('disk full');
		}
	});
	expect(await json(await putKey(a, 'glow-flicker', { enabled: true }))).toMatchObject({
		status: 500,
		code: 'internal'
	});
});

test('no session is 401 not_joined; a guest or host is 403 admin_only, at the hook and in the handler', async () => {
	const app = installApp();
	const calls = [
		[PATH, 'GET', PATH],
		[`${PATH}/glow-flicker`, 'PUT', `${PATH}/[key]`]
	] as const;
	for (const [cookies, status, code] of [
		[jar(), 401, 'not_joined'],
		[guest(app), 403, 'admin_only']
	] as const)
		for (const [path, method, route] of calls) {
			let ran = false;
			const resolve = async () => ((ran = true), new Response('ran'));
			const body = method === 'PUT' ? { enabled: true } : undefined;
			const r = await handle({ event: event(cookies, path, method, body, route), resolve } as never);
			expect(r.status, `${method} ${path}`).toBe(status);
			expect((await r.json()) as unknown).toEqual({ ok: false, code, retryable: false });
			expect(ran).toBe(false);
		}
	expect((await list(event(guest(app), PATH))).status).toBe(403);
});

test('the admin channel: a write or an auto-off is one admin.tv-extras delta; an auto-off is one Needs-you row', () => {
	const app = installApp();
	const snap = (): AdminSnapshot => ({ tvExtras: withScreens(app.tvExtras.admin(), []) }) as AdminSnapshot;
	// Off by name first, so switching it on is a change whatever the catalogue's default (TV-67).
	app.tvExtras.set('phase-crossfade', false);
	const before = seenOf({ ...snap(), workers: [], queue: { running: [], waiting: [] }, needsYou: [] }, 0);
	app.tvExtras.set('phase-crossfade', true);
	const after = { ...snap(), workers: [], queue: { running: [], waiting: [] }, needsYou: [] };
	const { d } = adminDeltas(before, after);
	expect(d.filter((x) => x.type === 'admin.tv-extras')).toHaveLength(1);
	expect(d.find((x) => x.type === 'admin.tv-extras')).toMatchObject({ defs: app.tvExtras.admin().defs });
	// Unchanged extras send nothing.
	expect(adminDeltas(seenOf(after, 1), after).d.filter((x) => x.type === 'admin.tv-extras')).toEqual([]);

	const at = new Date(T0).toISOString();
	const items = needsYouOf(
		{
			workers: [],
			blocked: [],
			online: 1,
			checks: [],
			https: true,
			extrasOff: [
				{ key: 'phase-crossfade', label: 'admin.tvExtras.key.phaseCrossfade.label', screen: 'Living room', at }
			]
		},
		() => at
	);
	expect(items).toEqual([
		{
			id: 'tv-extra-off-phase-crossfade',
			level: 'warn',
			kind: 'tv-extra-off',
			params: {
				key: 'phase-crossfade',
				extra: 'admin.tvExtras.key.phaseCrossfade.label',
				screen: 'Living room',
				time: at
			},
			at
		}
	]);
});
