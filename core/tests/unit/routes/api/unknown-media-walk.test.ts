// XR-API-04: a media id this box doesn't know is `404 not_found` on every route that takes one. The routes with a
// `[mediaId]` in their path are found from the route files, so a new one is walked as soon as it exists; the routes
// that take a media id in their body are named below. Each is called by a caller who passes every gate (an admin
// session and a joined singer) against an empty library, so the only refusal left is the unknown id.
import { afterEach, expect, test } from 'bun:test';
import { isHttpError } from '@sveltejs/kit';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { repoRoot } from '$test';
import { migratedDb } from '$lib/server/db/test-db';
import { ADMIN_COOKIE, HostKey } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SESSION_COOKIE, SingerRepository } from '$lib/server/singers/repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { PendingDeletes } from '$lib/server/media/library-manage';
import { createSigner } from '$lib/server/signed-token';
import { MediaRepository } from '$lib/server/media/repository';
import { JobRepository } from '$lib/server/jobs/repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { routeEvent } from '../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const NOW = 1_700_000_000_000;
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
type Method = (typeof METHODS)[number];
const UNKNOWN = 'no-such-song';

/** The routes that take a media id in their body, with a body naming only unknown ones. */
const IN_BODY: Record<string, unknown> = {
	'POST /api/process': { mediaId: UNKNOWN },
	'POST /api/admin/library/merge': { keepId: UNKNOWN, dropId: `${UNKNOWN}-2` },
	'POST /api/admin/library/different': { mediaIds: [UNKNOWN, `${UNKNOWN}-2`] },
	'POST /api/admin/banned-songs': { mediaId: UNKNOWN }
};

/** A path route's body, valid but for the id: a malformed body is a 400 before any lookup, as it should be. */
const PATH_BODY: Record<string, unknown> = {
	'PATCH /api/admin/library/[mediaId]': { title: 'A title' },
	'PUT /api/admin/library/[mediaId]/keep': { kept: true },
	'PUT /api/admin/library/[mediaId]/lyrics': { offsetMs: 100 },
	'POST /api/admin/library/[mediaId]/lyrics/undo': { undo: 'x' },
	'POST /api/admin/library/[mediaId]/restore': { undo: 'x' },
	'POST /api/songs/[mediaId]/lyrics-report': { kind: 'timing' }
};

/** 404 off the envelope: SvelteKit's error(), read by status alone (XR-API-02). */
const OFF_ENVELOPE = new Set(['GET /api/audit/[mediaId]']);

/** Not a lookup: the Undo of a delete reads the song's pending delete, so a song with none is past its window. */
const OTHER: Record<string, { status: number; code: string }> = {
	'POST /api/admin/library/[mediaId]/restore': { status: 410, code: 'undo_expired' }
};

/** A fresh app per call; any member a route reads before its lookup throws, naming it. */
function installApp(): Record<string, string> {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(NOW);
	const singers = new SingerRepository(db);
	const hostKey = new HostKey(new KeySessions(db), 'ADMIN-KEY-EXAMPLE-PLACEHOLDER');
	const attempts = new AttemptLedger(db);
	const base: Record<PropertyKey, unknown> = {
		singers,
		hostKey,
		people: new PeopleRepository(db),
		rooms,
		nights: { closedAt: () => null },
		activeRoomId: room.id,
		now: () => NOW,
		// What a lookup reads: the library, the line (a song playing is never one to look up), a delete in its Undo
		// window, the signer an Undo spends, and whether boot is still restoring the library (503, not 404).
		mediaById: new Map(),
		state: new AuthoritativeState(),
		pendingDeletes: new PendingDeletes(() => {}),
		signer: createSigner(),
		restoringMedia: () => false,
		// The song's own rows: its media row, and its job and attempt history.
		media: new MediaRepository(db, () => {}),
		jobs: new JobRepository(db, attempts),
		attempts
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = new Proxy(base, {
		get(target, key) {
			if (key in target || typeof key === 'symbol' || key === 'then') return target[key];
			throw new Error(`the route read app.${String(key)} before looking the song up`);
		}
	});
	return {
		[ADMIN_COOKIE]: hostKey.open(NOW),
		[SESSION_COOKIE]: singers.create('Theo', 1, NOW, room.id).sessionToken
	};
}

afterEach(() => void delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY]);

function exported(file: string): Method[] {
	const src = readFileSync(file, 'utf8');
	return METHODS.filter((m) => new RegExp(`export (const|async function|function) ${m}\\b`).test(src));
}

/** Every route whose id has a `[mediaId]`, from the route files. */
function inPath(): { id: string; file: string; methods: Method[] }[] {
	const root = join(repoRoot, 'src/routes');
	const walk = (dir: string): string[] =>
		readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
			e.isDirectory() ? walk(join(dir, e.name)) : e.name === '+server.ts' ? [join(dir, e.name)] : []
		);
	return walk(join(root, 'api'))
		.map((file) => ({ id: '/' + relative(root, file).replace(/\/\+server\.ts$/, ''), file }))
		.filter(({ id }) => id.includes('[mediaId]'))
		.map((r) => ({ ...r, methods: exported(r.file) }));
}

function eventFor(id: string, method: Method, cookies: Record<string, string>, body?: unknown) {
	const url = new URL(id.replace('[mediaId]', UNKNOWN), ORIGIN);
	const write = method !== 'GET' && method !== 'HEAD';
	return routeEvent({
		request: new Request(url, {
			method,
			headers: { host: url.host, ...(write && { origin: ORIGIN, 'content-type': 'application/json' }) },
			body: write ? JSON.stringify(body ?? {}) : undefined
		}),
		url,
		route: { id },
		params: { mediaId: UNKNOWN },
		cookies: { get: (n: string) => cookies[n], getAll: () => [], set: () => {}, delete: () => {} },
		getClientAddress: () => '192.168.1.50',
		setHeaders: () => {},
		locals: {}
	});
}

async function answer(call: () => Promise<Response>): Promise<{ status: number | string; code?: unknown }> {
	try {
		const res = await call();
		const body = (await res.json().catch(() => null)) as { code?: unknown } | null;
		return { status: res.status, code: body?.code };
	} catch (e) {
		if (isHttpError(e)) return { status: e.status };
		return { status: `threw ${(e as Error).message}` };
	}
}

test('XR-API-04: an unknown media id is 404 not_found on every route that takes one', async () => {
	const calls: { where: string; id: string; file: string; method: Method; body?: unknown }[] = [];
	for (const { id, file, methods } of inPath())
		for (const method of methods)
			calls.push({ where: `${method} ${id}`, id, file, method, body: PATH_BODY[`${method} ${id}`] });
	for (const [where, body] of Object.entries(IN_BODY)) {
		const [method, id] = where.split(' ') as [Method, string];
		calls.push({ where, id, file: join(repoRoot, 'src/routes', id, '+server.ts'), method, body });
	}
	const wrong: string[] = [];
	for (const { where, id, file, method, body } of calls) {
		const mod = (await import(file)) as Record<string, (e: never) => Promise<Response>>;
		if (!mod[method]) {
			wrong.push(`${where}: no such route`);
			continue;
		}
		const cookies = installApp();
		const got = await answer(() => mod[method](eventFor(id, method, cookies, body) as never));
		const want = OTHER[where] ?? { status: 404, code: OFF_ENVELOPE.has(where) ? undefined : 'not_found' };
		const ok = got.status === want.status && got.code === want.code;
		if (!ok) wrong.push(`${where}: ${got.status} ${String(got.code ?? '')}`.trim());
	}
	// One list, so a failure names every route that moved, not the first.
	expect(wrong).toEqual([]);
	// Non-vacuous: the walk found the path routes, not a handful.
	expect(calls.length).toBeGreaterThan(15);
	for (const where of OFF_ENVELOPE) expect(calls.map((c) => c.where)).toContain(where);
});
