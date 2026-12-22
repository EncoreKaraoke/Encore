// XR-API-12: every route outside /api/admin declares who may call it, and the declaration is checked. The admin
// subtree has its own walk (tests/unit/routes/admin/route-walk.test.ts). Here every method of every other
// `/api/**` route file, found by reading the route files themselves, is either OPEN on purpose or refuses a caller
// with no session before it does any work. A new route or method is walked as soon as its file exists: it must
// answer a cookieless caller `401 not_joined`, or be listed below as open or as a named exception.
import { afterEach, expect, test } from 'bun:test';
import { isHttpError } from '@sveltejs/kit';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { repoRoot } from '$test';
import { migratedDb } from '$lib/server/db/test-db';
import { HostKey } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SESSION_COOKIE, SingerRepository } from '$lib/server/singers/repository';
import { routeEvent } from '../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const NOW = 1_700_000_000_000;
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
type Method = (typeof METHODS)[number];

/** Open by design: the door in, the TV's one read, and the reads a cold load makes (XR-API-09..11). */
const OPEN = new Set([
	'POST /api/account/login',
	'POST /api/account/reset',
	'POST /api/join',
	'GET /api/join/[code]',
	'GET /api/library',
	'GET /api/settings',
	'GET /api/tv/turns/[turnId]/lyrics',
	'GET /api/room/ended',
	'HEAD /api/ping'
]);

/** Gated, with an answer other than `401 not_joined` to a caller with no session. Each names why. */
const OTHER: Record<string, { status: number; body?: unknown }> = {
	// D-34: keeping a person needs the phone to prove it, so a cookieless phone is refused, not asked to join.
	'POST /api/me/keep': { status: 403, body: { ok: false, code: 'forbidden', retryable: false } },
	'DELETE /api/me/keep': { status: 403, body: { ok: false, code: 'forbidden', retryable: false } },
	// Off the envelope (XR-API-01): read by status alone (/removed, restoreCheck), and me/export has no app caller.
	'GET /api/me': { status: 401, body: { singer: null } },
	'GET /api/me/export': { status: 401, body: { error: 'join first' } },
	'GET /api/people': { status: 401, body: { error: 'join first' } },
	// SvelteKit's error(), thrown: the walk reads its status and body as the app would answer them.
	'GET /api/audit/[mediaId]': { status: 401, body: { message: 'not joined' } }
};

/** Needs more than a session: a joined guest who is neither the room's host nor a kept person (no device cookie)
 *  is refused `403 forbidden` before any work. The kept-only exits (D-34) and the room host's own controls (D-02). */
const STANDING = new Set([
	'DELETE /api/me/keep',
	'DELETE /api/me/session',
	'DELETE /api/me/sessions/others',
	'DELETE /api/me/history',
	'PUT /api/me/password',
	'DELETE /api/room/host',
	'PUT /api/room/host/locks'
]);

/** A route param that is checked before the gate gets a value it accepts, so the walk reaches the gate. */
const PARAMS: Record<string, string> = { answer: 'switch' };

const NOT_JOINED = { ok: false, code: 'not_joined', retryable: false };

/**
 * Any member the gate does not read throws, so a route that does work before its gate fails here by name. With
 * `joined`, a fresh guest is seated in the active room and its session token returned; a fresh app per call, so
 * one route's real work (a rename, a keep) never leaks into the next.
 */
function installApp(joined = false): string | undefined {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(NOW);
	const singers = new SingerRepository(db);
	// What a gate reads: the session, the admin session some reads also take, and the kept person. A joined
	// guest's gate also reads the room (is this the host?) and whether its night has closed.
	const base: Record<PropertyKey, unknown> = {
		singers,
		hostKey: new HostKey(new KeySessions(db), 'ADMIN-KEY-EXAMPLE-PLACEHOLDER'),
		people: new PeopleRepository(db),
		activeRoomId: room.id,
		now: () => NOW,
		...(joined && { rooms, nights: { closedAt: () => null } })
	};
	const app = new Proxy(base, {
		get(target, key) {
			if (key in target || typeof key === 'symbol' || key === 'then') return target[key];
			throw new Error(`the route read app.${String(key)} before refusing`);
		}
	});
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return joined ? singers.create('Theo', 1, NOW, room.id).sessionToken : undefined;
}

afterEach(() => void delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY]);

/** Every `/api/**` route file outside `/api/admin` with the methods it exports, as SvelteKit route ids. */
function routes(): { id: string; file: string; methods: Method[] }[] {
	const root = join(repoRoot, 'src/routes/api');
	const walk = (dir: string): string[] =>
		readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
			e.isDirectory()
				? e.name === 'admin' && dir === root
					? []
					: walk(join(dir, e.name))
				: e.name === '+server.ts'
					? [join(dir, e.name)]
					: []
		);
	return walk(root).map((file) => {
		const src = readFileSync(file, 'utf8');
		return {
			id: '/' + relative(join(repoRoot, 'src/routes'), file).replace(/\/\+server\.ts$/, ''),
			file,
			methods: METHODS.filter((m) => new RegExp(`export (const|async function|function) ${m}\\b`).test(src))
		};
	});
}

function eventFor(id: string, method: Method, session?: string) {
	const url = new URL(id.replace(/\[\.{0,3}(\w+)\]/g, 'x'), ORIGIN);
	const write = method !== 'GET' && method !== 'HEAD';
	const headers: Record<string, string> = {
		host: url.host,
		...(write && { origin: ORIGIN, 'content-type': 'application/json' })
	};
	return routeEvent({
		request: new Request(url, { method, headers, body: write ? '{}' : undefined }),
		url,
		route: { id },
		params: new Proxy({}, { get: (_, name) => PARAMS[String(name)] ?? 'x' }),
		cookies: {
			get: (name: string) => (name === SESSION_COOKIE ? session : undefined),
			getAll: () => [],
			set: () => {},
			delete: () => {}
		},
		getClientAddress: () => '192.168.1.50',
		setHeaders: () => {},
		locals: {}
	});
}

test('every route and method outside /api/admin is declared, and every declaration is a real route', () => {
	const found = routes().flatMap(({ id, methods }) => methods.map((m) => `${m} ${id}`));
	expect(found.length).toBeGreaterThan(70);
	for (const key of [...OPEN, ...Object.keys(OTHER), ...STANDING]) expect(found, key).toContain(key);
	expect(found.filter((k) => OPEN.has(k))).toHaveLength(OPEN.size);
});

test('XR-API-12: with no session, every gated route outside /api/admin refuses before it does any work', async () => {
	installApp();
	let gated = 0;
	const wrong: string[] = [];
	for (const { id, file, methods } of routes()) {
		const mod = (await import(file)) as Record<string, (e: never) => Promise<Response>>;
		for (const method of methods) {
			const where = `${method} ${id}`;
			if (OPEN.has(where)) continue;
			gated += 1;
			const want = OTHER[where] ?? { status: 401, body: NOT_JOINED };
			try {
				const res = await mod[method](eventFor(id, method) as never);
				const body: unknown = await res.json().catch(() => null);
				if (res.status !== want.status || JSON.stringify(body) !== JSON.stringify(want.body))
					wrong.push(`${where}: ${res.status} ${JSON.stringify(body)}`);
			} catch (e) {
				if (isHttpError(e)) {
					if (e.status !== want.status || JSON.stringify(e.body) !== JSON.stringify(want.body))
						wrong.push(`${where}: threw ${e.status} ${JSON.stringify(e.body)}`);
				} else wrong.push(`${where}: threw ${(e as Error).message}`);
			}
		}
	}
	// One list, so a failure names every route that moved, not the first.
	expect(wrong).toEqual([]);
	// Non-vacuous: the walk reached the gated surface, not a handful of files.
	expect(gated).toBeGreaterThan(70);
});

test('XR-API-03: a joined guest gets past every sign-in check, and is refused 403 only where it needs more', async () => {
	const FORBIDDEN = { ok: false, code: 'forbidden', retryable: false };
	let passed = 0;
	const wrong: string[] = [];
	for (const { id, file, methods } of routes()) {
		const mod = (await import(file)) as Record<string, (e: never) => Promise<Response>>;
		for (const method of methods) {
			const where = `${method} ${id}`;
			if (OPEN.has(where)) continue;
			const token = installApp(true);
			let status: number | null = null;
			let body: unknown = null;
			try {
				const res = await mod[method](eventFor(id, method, token) as never);
				status = res.status;
				body = await res.json().catch(() => null);
			} catch (e) {
				// Past the gate, a route does real work against an app with no such member: that is the pass.
				if (isHttpError(e)) [status, body] = [e.status, e.body];
			}
			if (STANDING.has(where)) {
				if (status !== 403 || JSON.stringify(body) !== JSON.stringify(FORBIDDEN))
					wrong.push(`${where}: ${status} ${JSON.stringify(body)}, not 403 forbidden`);
			} else if (status === 401) wrong.push(`${where}: a joined guest got 401 ${JSON.stringify(body)}`);
			else passed += 1;
		}
	}
	expect(wrong).toEqual([]);
	// Non-vacuous: the gated surface less the STANDING routes, each of which answered its 403.
	expect(passed).toBeGreaterThan(60);
});
