// ENC-QA-037 (05 phase 7): the admin security route walk. Every method of every `/api/admin/**` route file, found by
// reading the route files themselves, is refused without an admin session: 401 `not_joined` signed out and 403
// `admin_only` for a joined guest, at the hook and in the handler. The only open door is D-03's sign-in and
// "am I signed in?" on `/api/admin/session`.
import { afterEach, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { repoRoot } from '$test';
import { migratedDb } from '$lib/server/db/test-db';
import { HostKey } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SESSION_COOKIE, SingerRepository } from '$lib/server/singers/repository';
import { handle } from '$routes/../hooks.server';
import { routeEvent } from '../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const NOW = 1_700_000_000_000;
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
type Method = (typeof METHODS)[number];
/** D-03: the door. GET (and HEAD) say whether you are signed in, POST signs in; both are open by design. */
const DOOR = { id: '/api/admin/session', methods: ['GET', 'HEAD', 'POST'] as Method[] };

function installApp() {
	const db = migratedDb();
	const room = new RoomRepository(db).ensureActive(NOW);
	const app = {
		hostKey: new HostKey(new KeySessions(db), 'ADMIN-KEY-EXAMPLE-PLACEHOLDER'),
		singers: new SingerRepository(db),
		now: () => NOW
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, roomId: room.id };
}

afterEach(() => void delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY]);

/** Every `/api/admin/**` route file with the methods it exports, as SvelteKit route ids. */
function adminRoutes(): { id: string; file: string; methods: Method[] }[] {
	const root = join(repoRoot, 'src/routes/api/admin');
	const walk = (dir: string): string[] =>
		readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
			e.isDirectory() ? walk(join(dir, e.name)) : e.name === '+server.ts' ? [join(dir, e.name)] : []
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

function eventFor(id: string, method: Method, cookies: Record<string, string>) {
	const url = new URL(id.replace(/\[\.{0,3}(\w+)\]/g, 'x'), ORIGIN);
	const write = method !== 'GET' && method !== 'HEAD';
	// Same origin and a JSON body, so the hook's other-site and content-type refusals pass and only the admin gate is left.
	const headers: Record<string, string> = {
		host: url.host,
		...(write && { origin: ORIGIN, 'content-type': 'application/json' })
	};
	return routeEvent({
		request: new Request(url, { method, headers, body: write ? '{}' : undefined }),
		url,
		route: { id },
		locals: {},
		params: new Proxy({}, { get: () => 'x' }),
		cookies: { get: (n: string) => cookies[n] },
		getClientAddress: () => '192.168.1.50'
	});
}

const REACHED = 'reached the route';
const reached = () => new Response(REACHED);

test('the walk finds the admin routes and their methods, writes included', () => {
	const routes = adminRoutes();
	expect(routes.length).toBeGreaterThan(40);
	expect(routes.every((r) => r.methods.length > 0)).toBe(true);
	const writes = routes.flatMap((r) => r.methods.filter((m) => m !== 'GET' && m !== 'HEAD'));
	expect(writes.length).toBeGreaterThan(30);
});

test('ENC-QA-037: signed out, every method of every /api/admin/* route is 401 not_joined, at the hook and in its handler', async () => {
	installApp();
	for (const { id, file, methods } of adminRoutes()) {
		const mod = (await import(file)) as Record<string, (e: never) => Promise<Response>>;
		for (const method of methods) {
			const where = `${method} ${id}`;
			const atHook = await handle({ event: eventFor(id, method, {}), resolve: async () => reached() } as never);
			if (id === DOOR.id && DOOR.methods.includes(method)) {
				expect(await atHook.text(), where).toBe(REACHED);
				continue;
			}
			const inHandler = await mod[method](eventFor(id, method, {}) as never);
			for (const [at, res] of [
				['hook', atHook],
				['handler', inHandler]
			] as const) {
				expect(res.status, `${at} ${where}`).toBe(401);
				expect(await res.json(), `${at} ${where}`).toEqual({ ok: false, code: 'not_joined', retryable: false });
			}
		}
	}
});

test('ENC-QA-037: a joined guest, the host included, is 403 admin_only on every one, at the hook and in its handler', async () => {
	const { app, roomId } = installApp();
	const guest = { [SESSION_COOKIE]: app.singers.create('Theo', 1, NOW, roomId).sessionToken };
	for (const { id, file, methods } of adminRoutes()) {
		const mod = (await import(file)) as Record<string, (e: never) => Promise<Response>>;
		for (const method of methods) {
			if (id === DOOR.id && DOOR.methods.includes(method)) continue;
			const where = `${method} ${id}`;
			const atHook = await handle({ event: eventFor(id, method, guest), resolve: async () => reached() } as never);
			const inHandler = await mod[method](eventFor(id, method, guest) as never);
			for (const [at, res] of [
				['hook', atHook],
				['handler', inHandler]
			] as const) {
				expect(res.status, `${at} ${where}`).toBe(403);
				expect(await res.json(), `${at} ${where}`).toEqual({ ok: false, code: 'admin_only', retryable: false });
			}
		}
	}
});
