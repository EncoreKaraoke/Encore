// ENC-ADMA-001 ADM-SH-01 / ADM-SH-10 (00-shell §9.1): signed out, every admin page but sign-in and the key page lands on
// /admin/sign-in?next=…, and every /api/admin/* GET answers 401, generated from the route files themselves.
import { afterEach, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { isHttpError, isRedirect } from '@sveltejs/kit';
import { repoRoot } from '$test';
import { migratedDb } from '$lib/server/db/test-db';
import { ADMIN_COOKIE, HostKey } from '$lib/server/host-key';
import { SingerRepository } from '$lib/server/singers/repository';
import { handle } from '$routes/../hooks.server';
import { load as unpreviewedGate } from '$routes/admin/+layout.server';
import { load as signInLoad } from '$routes/admin/sign-in/+page.server';
import { load as accountsLoad } from '$routes/admin/+page.server';
import { adminGate, signInOnward } from '$lib/server/admin-gate';
import { isHost } from '$lib/server/host-gate';
import { load as notBuilt } from '$routes/admin/[...rest]/+page.server';
import { ADMIN_DOORS, safeAdminNext, signInHref } from '$lib/admin/next';

const APP_KEY = Symbol.for('encore.app');
const KEY = 'ADMIN-KEY-EXAMPLE-PLACEHOLDER';
const ORIGIN = 'http://192.168.1.20:3000';
const NOW = 1_700_000_000_000;

function installApp() {
	const db = migratedDb();
	// `singers`: an admin-only route's refusal reads the caller's session (D-49's banned songs, #2482).
	const app = { hostKey: new HostKey(db, KEY), singers: new SingerRepository(db), now: () => NOW };
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return app;
}

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

const cookiesOf = (values: Record<string, string> = {}) => ({ get: (n: string) => values[n] });

function pageEvent(path: string, cookies = cookiesOf()) {
	return { cookies, url: new URL(path, ORIGIN) } as never;
}

/** The layout gate on a PREVIEWED box (ENCORE_PREVIEW_UI=1); the unit tests' own box is not previewed. */
function gate(event: { cookies: ReturnType<typeof cookiesOf>; url: URL }) {
	const signedIn = isHost(event.cookies as never);
	adminGate(signedIn, event.url, true);
	return { admin: { signedIn } };
}

/** What a load threw: the redirect's status and location, or 'none' when it returned. */
async function outcome(run: () => unknown): Promise<{ status: number; location: string } | 'none'> {
	try {
		await run();
		return 'none';
	} catch (e) {
		if (isRedirect(e)) return { status: e.status, location: e.location };
		throw e;
	}
}

// 01 §2.2's admin URLs (00-shell ADM-SH-05/06), with a query, a child and an id: none of them renders signed out.
const GATED = [
	'/admin',
	'/admin?at=theo',
	'/admin/workers',
	'/admin/workers/w-1',
	'/admin/profile',
	'/admin/library',
	'/admin/library/m-1?tab=lyrics',
	'/admin/metrics',
	'/admin/banned-songs',
	'/admin/storage',
	'/admin/network',
	'/admin/sources',
	'/admin/rules',
	'/admin/tv-extras',
	'/admin/accounts',
	'/admin/access',
	'/admin/rooms',
	'/admin/about',
	'/admin/more',
	// Not a door: only the exact door paths are exempt.
	'/admin/sign-in-x',
	'/admin/key/extra'
];

test('ADM-SH-10: signed out, every admin URL but the doors is a 303 to /admin/sign-in?next=<that URL>', async () => {
	installApp();
	for (const path of GATED) {
		const url = new URL(path, ORIGIN);
		const got = await outcome(() => gate(pageEvent(path)));
		expect(got, path).toEqual({ status: 303, location: `/admin/sign-in?next=${encodeURIComponent(path)}` });
		expect(got !== 'none' && got.location, path).toBe(signInHref(url.pathname, url.search));
	}
	expect(signInHref('/admin/storage', '')).toBe('/admin/sign-in?next=%2Fadmin%2Fstorage');
});

test('ADM-SH-10: /admin/sign-in and /admin/key render signed out', async () => {
	installApp();
	expect(ADMIN_DOORS).toEqual(['/admin/sign-in', '/admin/key']);
	for (const path of ['/admin/sign-in', '/admin/sign-in?expired=1&next=%2Fadmin', '/admin/key'])
		expect(await gate(pageEvent(path)), path).toEqual({ admin: { signedIn: false } });
});

test('ADM-SH-10: a live admin session opens every admin URL; a revoked or foreign cookie does not', async () => {
	const app = installApp();
	const token = app.hostKey.open(NOW);
	for (const path of [...GATED, ...ADMIN_DOORS])
		expect(await gate(pageEvent(path, cookiesOf({ [ADMIN_COOKIE]: token }))), path).toEqual({
			admin: { signedIn: true }
		});
	// The old cookie name is never read (ADM-SH-10), and a revoked session is signed out (ADM-SH-13).
	expect(await outcome(() => gate(pageEvent('/admin', cookiesOf({ encore_host: token }))))).not.toBe('none');
	app.hostKey.revoke(token);
	expect(await outcome(() => gate(pageEvent('/admin/library', cookiesOf({ [ADMIN_COOKIE]: token }))))).toEqual({
		status: 303,
		location: '/admin/sign-in?next=%2Fadmin%2Flibrary'
	});
});

test('A-04 §1: signed in, sign-in goes on to a safe `next` under /admin, else A-06', async () => {
	const cases: [string | null, string][] = [
		['/admin/storage', '/admin/storage'],
		['/admin/library?q=a', '/admin/library?q=a'],
		[null, '/admin'],
		['https://evil.example/', '/admin'],
		['//evil.example', '/admin'],
		['/settings', '/admin'],
		['/adminx', '/admin'],
		['/admin/../tv', '/admin']
	];
	for (const [next, to] of cases) {
		expect(safeAdminNext(next), String(next)).toBe(to);
		const url = new URL('/admin/sign-in', ORIGIN);
		if (next !== null) url.searchParams.set('next', next);
		expect(await outcome(() => signInOnward(true, url, true)), String(next)).toEqual({ status: 303, location: to });
	}
	expect(await outcome(() => signInOnward(false, new URL('/admin/sign-in?next=%2Fadmin', ORIGIN), true))).toBe('none');
	// A-04 §6.4: the guest panel shows signed in too.
	expect(await outcome(() => signInOnward(true, new URL('/admin/sign-in?guest', ORIGIN), true))).toBe('none');
});

test('ADM-SH-13: `next` is resolved as the browser would before the /admin test, so a dot segment cannot leave it', () => {
	expect(safeAdminNext('/admin/../host')).toBe('/admin');
	expect(safeAdminNext('/admin/./storage')).toBe('/admin/storage');
	expect(safeAdminNext('/admin/library/../storage?x=1')).toBe('/admin/storage?x=1');
});

test('ADM-SH-13: the /admin test reads the decoded path, so an encoded area name or dot segment cannot stand in', () => {
	expect(safeAdminNext('/admin/..%2Fhost')).toBe('/admin');
	expect(safeAdminNext('/admin/%2E%2E/host')).toBe('/admin');
	expect(safeAdminNext('/admin/..%5Chost')).toBe('/admin');
	expect(safeAdminNext('/admin%2F..%2Fhost')).toBe('/admin');
	expect(safeAdminNext('/admin/../..//evil.example')).toBe('/admin');
	// An encoded `/admin` is the decoded `/admin`, and stays there.
	expect(safeAdminNext('/%61dmin/storage')).toBe('/%61dmin/storage');
	expect(safeAdminNext('/%61dmin/..%2Fhost')).toBe('/admin');
	expect(safeAdminNext('/admin/storage?x=a%2Fb')).toBe('/admin/storage?x=a%2Fb');
});

/** What a load threw as an HTTP error's status, or 0 when it returned. */
async function httpStatus(run: () => unknown): Promise<number> {
	try {
		await run();
		return 0;
	} catch (e) {
		if (isHttpError(e)) return e.status;
		throw e;
	}
}

test('not previewed (DL-BLD-58): the old flow stands, /admin goes to /host?next=, and the new doors are a 404', async () => {
	installApp();
	// The gate lets every admin URL through on an unpreviewed box, signed out included, and opens no admin channel.
	for (const path of GATED)
		expect(await unpreviewedGate(pageEvent(path)), path).toEqual({ admin: { signedIn: false, preview: false } });
	// The old Accounts page's requireHost sends a signed-out browser to /host, as main does (a 303 keeps `#k=`).
	const accounts = { ...(pageEvent('/admin?at=theo') as object), parent: async () => ({}) } as never;
	expect(await outcome(() => accountsLoad(accounts))).toEqual({
		status: 303,
		location: `/host?next=${encodeURIComponent('/admin?at=theo')}`
	});
	// /admin/sign-in is a 404, signed in or out, and an unbuilt admin URL is a 404 as on main.
	for (const signedIn of [false, true]) {
		const event = { url: new URL('/admin/sign-in', ORIGIN), parent: async () => ({ admin: { signedIn } }) } as never;
		expect(await httpStatus(() => signInLoad(event)), String(signedIn)).toBe(404);
	}
	const unbuilt = { parent: () => unpreviewedGate(pageEvent('/admin/storage')) } as never;
	expect(await httpStatus(() => notBuilt(unbuilt))).toBe(404);
});

test('ADM-SH-10: an admin URL with no screen yet is gated like the rest, then a 404 once signed in', async () => {
	installApp();
	const parentThrows = { parent: () => gate(pageEvent('/admin/storage')) } as never;
	expect(await outcome(() => notBuilt(parentThrows))).toEqual({
		status: 303,
		location: '/admin/sign-in?next=%2Fadmin%2Fstorage'
	});
	const signedIn = { parent: async () => ({ admin: { signedIn: true } }) } as never;
	let status = 0;
	try {
		await notBuilt(signedIn);
	} catch (e) {
		status = isHttpError(e) ? e.status : -1;
	}
	expect(status).toBe(404);
});

/** Every `/api/admin/**` route file that exports a GET, as its SvelteKit route id. */
function adminGetRoutes(): { id: string; file: string }[] {
	const root = join(repoRoot, 'src/routes/api/admin');
	const walk = (dir: string): string[] =>
		readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
			e.isDirectory() ? walk(join(dir, e.name)) : e.name === '+server.ts' ? [join(dir, e.name)] : []
		);
	return walk(root)
		.filter((f) => /export const GET\b/.test(readFileSync(f, 'utf8')))
		.map((f) => ({
			id: '/' + relative(join(repoRoot, 'src/routes'), f).replace(/\/\+server\.ts$/, ''),
			file: f
		}));
}

test('ADM-SH-01 / ADM-SH-11: every /api/admin/* GET is 401 not_joined signed out, at the hook and in its handler', async () => {
	installApp();
	const routes = adminGetRoutes();
	expect(routes.length).toBeGreaterThan(5);
	for (const { id, file } of routes) {
		const path = id.replace(/\[(\w+)\]/g, 'x');
		const url = new URL(path, ORIGIN);
		const event = {
			request: new Request(url, { method: 'GET', headers: { host: url.host } }),
			url,
			route: { id },
			params: { id: 'x', personId: 'x', testId: 'x', key: 'x', mediaId: 'x', roomId: 'x' },
			cookies: cookiesOf(),
			getClientAddress: () => '192.168.1.50'
		};
		const resolved = new Response('{"ok":true,"data":{"signedIn":false}}', { status: 200 });
		const atHook = await handle({ event, resolve: async () => resolved } as never);
		const { GET } = (await import(file)) as { GET: (e: never) => Promise<Response> };
		const inHandler = await GET(event as never);
		// D-03: GET /api/admin/session is the door's "am I signed in?", open by design; it says no and nothing else.
		if (id === '/api/admin/session') {
			expect(atHook, id).toBe(resolved);
			expect(await inHandler.json(), id).toEqual({ ok: true, data: { signedIn: false } });
			continue;
		}
		for (const [where, res] of [
			['hook', atHook],
			['handler', inHandler]
		] as const) {
			expect(res.status, `${where} ${id}`).toBe(401);
			expect(await res.json(), `${where} ${id}`).toEqual({ ok: false, code: 'not_joined', retryable: false });
		}
	}
});
