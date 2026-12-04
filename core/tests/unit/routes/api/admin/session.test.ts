// ENC-API-015 (D-03): the admin door. `/api/admin/session` and `/sessions`, the `encore_admin` cookie (the old
// `encore_host` is never read), and a 401 on every `/api/admin/*` route without a session, in the hook and the handler.
import { test, expect, afterEach } from 'bun:test';
import { join } from 'node:path';
import { at } from '$test';
import { migratedDb } from '$lib/server/db/test-db';
import { ADMIN_COOKIE, ADMIN_SESSION_MS, HostKey, OLD_HOST_COOKIE } from '$lib/server/host-key';
import { DEVICE_COOKIE, PeopleRepository } from '$lib/server/people/repository';
import { SingerRepository } from '$lib/server/singers/repository';
import { handle } from '$routes/../hooks.server';
import { DELETE as signOut, GET as session, POST as signIn } from '$routes/api/admin/session/+server';
import { DELETE as signOutAll } from '$routes/api/admin/sessions/+server';

const APP_KEY = Symbol.for('encore.app');
const KEY = 'correct-horse-battery-staple-admin-door';
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

function installApp() {
	const db = migratedDb();
	const app = {
		db,
		people: new PeopleRepository(db),
		singers: new SingerRepository(db),
		hostKey: new HostKey(db, KEY),
		now: () => T0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return app;
}

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

function jar(initial: Record<string, string> = {}) {
	const values = new Map(Object.entries(initial));
	const set: { name: string; value: string; opts: Record<string, unknown> }[] = [];
	return {
		values,
		set,
		get: (name: string) => values.get(name),
		set_(name: string, value: string, opts: Record<string, unknown>) {
			set.push({ name, value, opts });
			values.set(name, value);
		},
		delete: (name: string) => void values.delete(name)
	};
}

function event(path: string, method: string, cookies: ReturnType<typeof jar>, body?: unknown, routeId?: string) {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method,
		headers: { host: '192.168.1.20:3000', origin: ORIGIN, 'content-type': 'application/json' },
		body: body === undefined || method === 'GET' ? undefined : JSON.stringify(body)
	});
	return {
		request,
		url,
		params: { personId: 'someone' },
		route: { id: routeId ?? path },
		getClientAddress: () => '192.168.1.50',
		cookies: { get: cookies.get, set: cookies.set_.bind(cookies), delete: cookies.delete }
	} as never;
}

/** Every `+server.ts` under `src/routes/api/admin`, as its route id and module: the walk grows with the routes. */
async function adminRoutes() {
	const root = at('src/routes');
	const files = [...new Bun.Glob('api/admin/**/+server.ts').scanSync(root)];
	expect(files.length).toBeGreaterThanOrEqual(5);
	return Promise.all(
		files.map(async (file) => ({
			id: `/${file.replace(/\/\+server\.ts$/, '')}`,
			mod: (await import(join(root, file))) as Record<string, (e: never) => Promise<Response>>
		}))
	);
}

const open = (id: string, method: string) => id === '/api/admin/session' && (method === 'GET' || method === 'POST');

test('D-03 every /api/admin/* route answers 401 without a session, from the hook and from its own handler', async () => {
	installApp();
	const callers = { cookieless: jar(), planted: jar({ [ADMIN_COOKIE]: 'x'.repeat(43) }) };
	let walked = 0;
	for (const { id, mod } of await adminRoutes()) {
		for (const method of METHODS) {
			if (!mod[method] || open(id, method)) continue;
			for (const [who, cookies] of Object.entries(callers)) {
				let ran = false;
				const resolve = async () => ((ran = true), new Response('route ran'));
				const hooked = await handle({ event: event(id, method, cookies, {}, id), resolve } as never);
				expect(hooked.status, `hook ${method} ${id} ${who}`).toBe(401);
				expect(ran, `hook ${method} ${id} ${who}`).toBe(false);
				const direct = await mod[method](event(id, method, cookies, {}));
				expect(direct.status, `handler ${method} ${id} ${who}`).toBe(401);
				expect(await direct.json()).toEqual({ ok: false, code: 'not_joined', retryable: false });
				expect(await hooked.json()).toEqual({ ok: false, code: 'not_joined', retryable: false });
			}
			walked++;
		}
	}
	expect(walked).toBeGreaterThanOrEqual(5);
});

test('D-03 a request with only encore_host gets 401, and the 401 clears that cookie', async () => {
	const app = installApp();
	// Even a token that is live under the new name is nothing under the old one.
	const cookies = jar({ [OLD_HOST_COOKIE]: app.hostKey.open(T0) });
	const resolve = async () => new Response('route ran');
	for (const res of [
		await handle({ event: event('/api/admin/sessions', 'DELETE', cookies), resolve } as never),
		await signOutAll(event('/api/admin/sessions', 'DELETE', cookies))
	]) {
		expect(res.status).toBe(401);
		expect(res.headers.get('set-cookie')).toBe(`${OLD_HOST_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict`);
	}
	expect((await (await session(event('/api/admin/session', 'GET', cookies))).json()).data).toEqual({ signedIn: false });
	// Without the old cookie the 401 sets nothing.
	expect((await signOutAll(event('/api/admin/sessions', 'DELETE', jar()))).headers.get('set-cookie')).toBeNull();
});

test('D-03 POST /api/admin/session sets a strict HttpOnly encore_admin cookie; GET then reports the key session', async () => {
	installApp();
	const cookies = jar();
	const res = await signIn(event('/api/admin/session', 'POST', cookies, { key: KEY }));
	expect(res.status).toBe(200);
	const until = new Date(T0 + ADMIN_SESSION_MS).toISOString();
	expect(await res.json()).toEqual({ ok: true, data: { until, via: 'key' } });
	expect(cookies.set).toHaveLength(1);
	expect(cookies.set[0]!.name).toBe(ADMIN_COOKIE);
	expect(cookies.set[0]!.value).not.toBe(KEY);
	expect(cookies.set[0]!.opts).toMatchObject({ httpOnly: true, sameSite: 'strict', path: '/', maxAge: 30 * 86_400 });
	const me = await session(event('/api/admin/session', 'GET', cookies));
	expect(await me.json()).toEqual({ ok: true, data: { signedIn: true, via: 'key', until } });
});

test('D-03 POST /api/admin/session: an empty key is 400, a wrong one 401 with nothing set, and the hook lets both in', async () => {
	installApp();
	const cookies = jar();
	expect((await signIn(event('/api/admin/session', 'POST', cookies, {}))).status).toBe(400);
	const wrong = await signIn(event('/api/admin/session', 'POST', cookies, { key: `${KEY}x` }));
	expect(wrong.status).toBe(401);
	expect(await wrong.json()).toEqual({ ok: false, code: 'forbidden', retryable: false });
	expect(cookies.set).toHaveLength(0);
	const resolve = async () => new Response('route ran');
	for (const method of ['GET', 'POST'])
		expect(
			await (await handle({ event: event('/api/admin/session', method, jar(), {}), resolve } as never)).text()
		).toBe('route ran');
});

test('D-03 DELETE /api/admin/session signs out this browser only; DELETE /api/admin/sessions signs out every key session', async () => {
	const app = installApp();
	const mine = jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) });
	const other = jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) });
	const third = jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) });
	expect((await signOut(event('/api/admin/session', 'DELETE', mine))).status).toBe(200);
	expect(mine.values.has(ADMIN_COOKIE)).toBe(false);
	expect(app.hostKey.isHost(other.get(ADMIN_COOKIE), T0)).toBe(true);
	expect((await signOutAll(event('/api/admin/sessions', 'DELETE', other))).status).toBe(200);
	expect(app.hostKey.isHost(third.get(ADMIN_COOKIE), T0)).toBe(false);
});

test('D-03 an admin login is via "login": it passes the guard, and has no session row to sign out here', async () => {
	const app = installApp();
	const { person, token } = app.people.create('Owner', '#a796ff', T0);
	app.people.setLogin(person.id, 'owner', '$argon2id$stub', T0);
	app.people.setAdmin(person.id, true, T0);
	const cookies = jar({ [DEVICE_COOKIE]: token });
	expect((await (await session(event('/api/admin/session', 'GET', cookies))).json()).data).toEqual({
		signedIn: true,
		via: 'login'
	});
	const res = await signOut(event('/api/admin/session', 'DELETE', cookies));
	expect(res.status).toBe(409);
	expect(await res.json()).toEqual({ ok: false, code: 'stale', retryable: false, detail: { via: 'login' } });
});
