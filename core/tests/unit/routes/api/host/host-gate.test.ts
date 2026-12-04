// Every host-only route refuses a guest, the TV and a cookieless caller, and the key is the one way in (#1080).
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { AuthoritativeState } from '$lib/server/state/store';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { handle } from '$routes/../hooks.server';
import { POST as hostPost } from '$routes/api/admin/session/+server';
import { DELETE as hostDelete } from '$routes/api/admin/sessions/+server';
import { PUT as putGlobal } from '$routes/api/admin/network/+server';
import { GET as getProfile, PUT as putProfile } from '$routes/api/admin/profile/+server';
import { GET as getWorkerSettings, PUT as putWorkerSettings } from '$routes/api/admin/workers/[id]/settings/+server';
import { DELETE as resetWorkerField } from '$routes/api/admin/workers/[id]/settings/[key]/+server';
import { PUT as putRoom } from '$routes/api/room/settings/+server';
import { POST as leave } from '$routes/api/room/leave/+server';
import { NightLog } from '$lib/server/nights/repository';
import { GET as getAudit } from '$routes/api/audit/[mediaId]/+server';
import { GET as getMetrics } from '$routes/api/metrics/+server';
import { POST as reselect } from '$routes/api/admin/library/lyrics-reselect/+server';
import { POST as lyricsEdit } from '$routes/api/admin/library/lyrics-edit/+server';
import { POST as lyricsUndo } from '$routes/api/admin/library/lyrics-edit/undo/+server';
import { POST as lyricsAuto } from '$routes/api/admin/library/lyrics-edit/auto/+server';
import { POST as lyricsOffset } from '$routes/api/admin/library/lyrics-edit/offset/+server';
import { GET as libraryList } from '$routes/api/admin/library/+server';
import { DELETE as libraryDelete, PATCH as rename } from '$routes/api/admin/library/[mediaId]/+server';
import { PUT as keep } from '$routes/api/admin/library/[mediaId]/keep/+server';
import { POST as undoDelete } from '$routes/api/admin/library/[mediaId]/restore/+server';
import { POST as bulk } from '$routes/api/admin/library/bulk/+server';
import { GET as getSizes } from '$routes/api/admin/library/sizes/+server';
import { GET as getSameSong } from '$routes/api/admin/library/same-song/+server';
import { POST as merge } from '$routes/api/admin/library/merge/+server';
import { POST as different } from '$routes/api/admin/library/different/+server';
import { POST as rescan } from '$routes/api/admin/library/rescan/+server';
import { POST as showNight } from '$routes/api/room/night/show/+server';
import { GET as getChecks } from '$routes/api/room/checks/+server';
import { POST as recheck } from '$routes/api/room/checks/[id]/recheck/+server';
import { POST as soundTest } from '$routes/api/room/checks/sound/test/+server';
import { AttemptLedger } from '$lib/server/jobs/attempts';
import { MediaRepository } from '$lib/server/media/repository';
import { PlayLog } from '$lib/server/media/play-log';

const APP_KEY = Symbol.for('encore.app');
const KEY = 'correct-horse-battery-staple';
const ORIGIN = 'http://192.168.1.20:3000';

function installApp() {
	const db = migratedDb();
	const app = {
		db,
		singers: new SingerRepository(db),
		hostKey: new HostKey(db, KEY),
		settings: new SettingsRepository(db),
		state: new AuthoritativeState(),
		presence: new PresenceTracker(),
		activeRoomId: 'room-1',
		// No room row: no opt-in host, so every room control is any joined singer's (D-02).
		rooms: { host: () => null, endInvites: () => {} },
		mediaById: new Map<string, unknown>(),
		attempts: new AttemptLedger(db),
		media: new MediaRepository(db),
		playLog: new PlayLog(db),
		nights: new NightLog(db),
		publish: () => {},
		now: () => 1_700_000_000_000
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return app;
}

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

/** A SvelteKit cookie jar over a plain map, recording what a route set. */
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
function event(
	path: string,
	method: string,
	cookies: ReturnType<typeof jar>,
	body?: unknown,
	headers: Record<string, string> = {},
	routeId: string | null = null
) {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method,
		headers: {
			host: '192.168.1.20:3000',
			...(body === undefined ? {} : { 'content-type': 'application/json' }),
			...headers
		},
		body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
	});
	return {
		request,
		url,
		route: { id: routeId },
		getClientAddress: () => '192.168.1.50',
		cookies: { get: cookies.get, set: cookies.set_.bind(cookies), delete: cookies.delete }
	} as never;
}

async function unlock(): Promise<ReturnType<typeof jar>> {
	const cookies = jar();
	const res = await hostPost(event('/api/admin/session', 'POST', cookies, { key: KEY }));
	expect(res.status).toBe(200);
	return cookies;
}

test('a joined guest, the TV and a cookieless caller are refused on every host-only write', async () => {
	const app = installApp();
	const guest = app.singers.create('Ana', 1, 0, 'room-1');
	const callers = {
		guest: jar({ [SESSION_COOKIE]: guest.sessionToken }),
		// The TV carries only its seat cookie, which grants nothing.
		tv: jar({ encore_tv: 'some-screen' }),
		cookieless: jar()
	};
	for (const [who, cookies] of Object.entries(callers)) {
		// No room write takes the quality ceiling (D-31): refused for a guest, unjoined for the TV and a stranger.
		const ceiling = await putRoom(event('/api/room/settings', 'PUT', cookies, { patch: { maxQualityRank: 1 } }));
		expect(ceiling.status, who).toBe(who === 'guest' ? 400 : 401);
		// Every /api/admin/* route (D-03): 401 without an admin session. The quality ceiling is the model profile's now
		// (D-31), so it is one of them.
		const worker = { params: { id: 'w1', key: 'stems.model' } };
		const m1 = { params: { mediaId: 'm1' } };
		const results = [
			await putGlobal(event('/api/admin/network', 'PUT', cookies, { joinOrigin: 'http://evil.example' })),
			await getProfile(event('/api/admin/profile', 'GET', cookies)),
			await putProfile(event('/api/admin/profile', 'PUT', cookies, { maxQualityRank: 1 })),
			await getWorkerSettings({
				...(event('/api/admin/workers/w1/settings', 'GET', cookies) as object),
				...worker
			} as never),
			await putWorkerSettings({
				...(event('/api/admin/workers/w1/settings', 'PUT', cookies, { stems: {} }) as object),
				...worker
			} as never),
			await resetWorkerField({
				...(event('/api/admin/workers/w1/settings/stems.model', 'DELETE', cookies) as object),
				...worker
			} as never),
			await reselect(event('/api/admin/library/lyrics-reselect', 'POST', cookies, { mediaId: 'm1', text: 'x' })),
			await lyricsEdit(
				event('/api/admin/library/lyrics-edit', 'POST', cookies, { mediaId: 'm1', rev: 0, lines: [{ text: 'x' }] })
			),
			await lyricsUndo(event('/api/admin/library/lyrics-edit/undo', 'POST', cookies, { mediaId: 'm1', rev: 0 })),
			await lyricsAuto(event('/api/admin/library/lyrics-edit/auto', 'POST', cookies, { mediaId: 'm1', rev: 0 })),
			await lyricsOffset(
				event('/api/admin/library/lyrics-edit/offset', 'POST', cookies, { mediaId: 'm1', offsetMs: 50 })
			),
			await libraryList(event('/api/admin/library', 'GET', cookies)),
			await rename({ ...(event('/api/admin/library/m1', 'PATCH', cookies, { title: 'x' }) as object), ...m1 } as never),
			await keep({
				...(event('/api/admin/library/m1/keep', 'PUT', cookies, { kept: true }) as object),
				...m1
			} as never),
			await libraryDelete({ ...(event('/api/admin/library/m1', 'DELETE', cookies) as object), ...m1 } as never),
			await undoDelete({
				...(event('/api/admin/library/m1/restore', 'POST', cookies, { undo: 'x' }) as object),
				...m1
			} as never),
			...(await Promise.all(
				(['keep', 'unkeep', 'delete', 'undo', 'bogus'] as const).map((action) =>
					bulk(event('/api/admin/library/bulk', 'POST', cookies, { action, mediaIds: ['m1'] }))
				)
			)),
			await getSizes(event('/api/admin/library/sizes', 'GET', cookies)),
			await getSameSong(event('/api/admin/library/same-song', 'GET', cookies)),
			await merge(event('/api/admin/library/merge', 'POST', cookies, { keepId: 'm1', dropId: 'm2' })),
			await different(event('/api/admin/library/different', 'POST', cookies, { mediaIds: ['m1', 'm2'] })),
			await rescan(event('/api/admin/library/rescan', 'POST', cookies, {}))
		];
		expect(
			results.map((r) => r.status),
			who
			// D-46: a joined guest is 403 admin_only; the TV and a cookieless caller have no session, 401.
		).toEqual(results.map(() => (who === 'guest' ? 403 : 401)));
	}
	expect(app.settings.getGlobal().joinOrigin).toBe('');
	expect(app.settings.getProfile().maxQualityRank).toBeNull();
});

test('the Party writes are any joined singer’s; the TV and a cookieless caller are still refused', async () => {
	const app = installApp();
	const guest = jar({ [SESSION_COOKIE]: app.singers.create('Ana', 1, 0, 'room-1').sessionToken });
	for (const cookies of [jar({ encore_tv: 'some-screen' }), jar()]) {
		const results = [
			await putRoom(event('/api/room/settings', 'PUT', cookies, { patch: { whoCanSkip: 'singer' } })),
			await showNight(event('/api/room/night/show', 'POST', cookies)),
			await getChecks(event('/api/room/checks', 'GET', cookies)),
			await recheck(event('/api/room/checks/tv/recheck', 'POST', cookies)),
			await soundTest(event('/api/room/checks/sound/test', 'POST', cookies))
		];
		// The room controls and the setup checks (D-13) answer an unjoined caller 401 `not_joined` (D-02).
		expect(results.map((r) => r.status)).toEqual([401, 401, 401, 401, 401]);
	}
	const res = await putRoom(event('/api/room/settings', 'PUT', guest, { patch: { whoCanSkip: 'singer' } }));
	expect(res.status).toBe(200);
	expect(app.settings.getRoom(app.activeRoomId).whoCanSkip).toBe('singer');
});

test('a guest presenting the guest session as the host cookie is not the host', async () => {
	const app = installApp();
	const guest = app.singers.create('Ana', 1, 0, 'room-1');
	const res = await putGlobal(
		event('/api/admin/network', 'PUT', jar({ [ADMIN_COOKIE]: guest.sessionToken }), { joinOrigin: 'http://x' })
	);
	expect(res.status).toBe(401);
});

test('the wrong key is refused and sets nothing; the right one sets a strict HttpOnly host cookie that then writes', async () => {
	installApp();
	const wrong = jar();
	expect((await hostPost(event('/api/admin/session', 'POST', wrong, { key: 'guess' }))).status).toBe(401);
	expect(wrong.set).toHaveLength(0);

	const host = await unlock();
	expect(host.set).toHaveLength(1);
	expect(host.set[0]!.name).toBe(ADMIN_COOKIE);
	expect(host.set[0]!.value).not.toBe(KEY);
	expect(host.set[0]!.opts).toMatchObject({ httpOnly: true, sameSite: 'strict', path: '/' });

	const res = await putGlobal(event('/api/admin/network', 'PUT', host, { joinOrigin: 'http://192.168.1.20:3000' }));
	expect(res.status).toBe(200);
});

test('signing out every host phone ends the session it was sent from too', async () => {
	installApp();
	const host = await unlock();
	const other = await unlock();
	expect((await hostDelete(event('/api/admin/sessions', 'DELETE', host))).status).toBe(200);
	const res = await putGlobal(event('/api/admin/network', 'PUT', other, { joinOrigin: 'http://192.168.1.20:3000' }));
	expect(res.status).toBe(401);
});

// API-07: an admin session grants nothing in room controls. Unjoined, the key's session is a stranger to the room.
test('an admin session grants nothing in room controls: unjoined it is 401 not_joined', async () => {
	installApp();
	const admin = await unlock();
	const res = await putRoom(event('/api/room/settings', 'PUT', admin, { patch: { whoCanSkip: 'singer' } }));
	expect(res.status).toBe(401);
	expect(await res.json()).toMatchObject({ ok: false, code: 'not_joined' });
	expect((await showNight(event('/api/room/night/show', 'POST', admin))).status).toBe(401);
});

test('Leave revokes the token on the server, so a copied cookie stops resolving', async () => {
	const app = installApp();
	const ana = app.singers.create('Ana', 1, 0, 'room-1');
	const copy = ana.sessionToken;
	expect((await leave(event('/api/room/leave', 'POST', jar({ [SESSION_COOKIE]: copy })))).status).toBe(200);
	expect(app.singers.bySessionToken(copy)).toBeNull();
});

test('a song history is the host only; a guest gets the catalog row the song page reads', async () => {
	const app = installApp();
	app.mediaById.set('m1', { id: 'm1', title: 'Caroline' });
	const call = (cookies: ReturnType<typeof jar>) =>
		getAudit({ ...(event('/api/audit/m1', 'GET', cookies) as object), params: { mediaId: 'm1' } } as never);
	expect(Object.keys(await (await call(jar())).json())).toEqual(['media']);
	expect(Object.keys(await (await call(await unlock())).json())).toEqual([
		'media',
		'processes',
		'plays',
		'hasHistory',
		'lyricsUndo',
		'lyricsNote'
	]);
});

test('a stale rev is refused on every lyrics write, bad lines are a 400, and unknown media is a 404', async () => {
	const app = installApp();
	// No vocals stem, so nothing here starts a re-time.
	app.mediaById.set('m1', {
		id: 'm1',
		source: 'youtube',
		sourceRef: 'vid',
		title: 'Caroline',
		durationSec: 200,
		stemStatus: 'ready'
	});
	const host = await unlock();
	const auto = (rev: number) =>
		lyricsAuto(event('/api/admin/library/lyrics-edit/auto', 'POST', host, { mediaId: 'm1', rev }));
	const ok = await auto(0);
	expect(ok.status).toBe(200);
	expect(await ok.json()).toEqual({ rev: 1 });
	expect(app.mediaById.get('m1')).toMatchObject({ lyricsEditRev: 1 });
	// A second host still on rev 0 cannot silently overwrite the first, on any of the four writes.
	expect((await auto(0)).status).toBe(409);
	const edit = (body: object) => lyricsEdit(event('/api/admin/library/lyrics-edit', 'POST', host, body));
	expect((await edit({ mediaId: 'm1', rev: 0, lines: [{ text: 'x' }] })).status).toBe(409);
	expect(
		(await reselect(event('/api/admin/library/lyrics-reselect', 'POST', host, { mediaId: 'm1', text: 'x', rev: 0 })))
			.status
	).toBe(409);
	expect((await edit({ mediaId: 'm1', rev: 1, lines: 'not a list' })).status).toBe(400);
	expect((await edit({ mediaId: 'nope', rev: 0, lines: [{ text: 'x' }] })).status).toBe(404);
	// Nothing kept yet, so Undo has nothing to put back.
	expect(
		(await lyricsUndo(event('/api/admin/library/lyrics-edit/undo', 'POST', host, { mediaId: 'm1', rev: 1 }))).status
	).toBe(409);
});

test('the nudge is stored on the step grid and in range, in the index, and leaves the words alone', async () => {
	const app = installApp();
	const sent: string[] = [];
	Object.assign(app, { syncRoom: () => sent.push('sync') });
	const song = {
		id: 'm1',
		source: 'youtube',
		sourceRef: 'vid',
		title: 'Caroline',
		durationSec: 200,
		stemStatus: 'ready'
	};
	app.mediaById.set('m1', { ...song, lyricsEditRev: 2, lyricsRef: 'derived/lyrics/m1-asr-word.json' });
	// A song with no timed words has nothing for a nudge to move.
	app.mediaById.set('m2', { ...song, id: 'm2' });
	const host = await unlock();
	const nudge = (body: object) => lyricsOffset(event('/api/admin/library/lyrics-edit/offset', 'POST', host, body));
	const bare = await nudge({ mediaId: 'm2', offsetMs: 50 });
	expect(await bare.json()).toEqual({
		ok: false,
		code: 'stale',
		retryable: false,
		detail: { reason: 'no-lyrics', message: 'that song has no timed lyrics to move yet' }
	});
	expect(bare.status).toBe(409);
	expect(app.mediaById.get('m2')).not.toHaveProperty('lyricsOffsetMs');

	const res = await nudge({ mediaId: 'm1', offsetMs: -230 });
	expect(await res.json()).toEqual({ offsetMs: -250 });
	expect(app.mediaById.get('m1')).toMatchObject({ lyricsOffsetMs: -250, lyricsEditRev: 2 });
	expect(app.media.byId('m1')?.lyricsOffsetMs).toBe(-250);
	expect(sent).toEqual(['sync']);
	expect(await (await nudge({ mediaId: 'm1', offsetMs: 99_999 })).json()).toEqual({ offsetMs: 3000 });
	expect((await nudge({ mediaId: 'm1', offsetMs: '50' })).status).toBe(400);
	expect((await nudge({ mediaId: 'nope', offsetMs: 50 })).status).toBe(404);
});

test('the lyrics-fix routes take JSON only, even without the hook', async () => {
	installApp();
	const host = await unlock();
	for (const [route, path] of [
		[lyricsEdit, '/api/admin/library/lyrics-edit'],
		[lyricsUndo, '/api/admin/library/lyrics-edit/undo'],
		[lyricsAuto, '/api/admin/library/lyrics-edit/auto'],
		[lyricsOffset, '/api/admin/library/lyrics-edit/offset']
	] as const) {
		const req = event(path, 'POST', host, '{"mediaId":"m1","rev":0}', { 'content-type': 'text/plain' });
		await expect(route(req)).rejects.toMatchObject({ status: 415 });
	}
});

test('the hook gates an /api/admin/* ROUTE however its path is spelled', async () => {
	installApp();
	const resolve = async () => new Response('route ran');
	const run = (e: never) => handle({ event: e, resolve } as never);
	const host = await unlock();
	const id = '/api/admin/library/sizes';
	// SvelteKit matches every one of these to that route; the hook keys on that match, not the raw path.
	const spellings = [
		id,
		'/api/%61dmin/library/sizes',
		'/%61pi/admin/library/sizes',
		`${id}/`,
		'/api/x/../admin/library/sizes'
	];
	for (const path of spellings) {
		expect((await run(event(path, 'GET', jar(), undefined, {}, id))).status, path).toBe(401);
		expect(await (await run(event(path, 'GET', host, undefined, {}, id))).text(), path).toBe('route ran');
	}
});

test('/api/metrics and its CSV are the admin’s: a guest gets no metrics (D-16)', async () => {
	const app = installApp() as Record<string, unknown>;
	app.workers = { list: () => [] };
	const resolve = async () => new Response('route ran');
	const run = (e: never) => handle({ event: e, resolve } as never);
	// The hook no longer stands in front of it: the route decides.
	expect(await (await run(event('/api/metrics', 'GET', jar(), undefined, {}, '/api/metrics'))).text()).toBe(
		'route ran'
	);
	expect((await getMetrics(event('/api/metrics', 'GET', jar()))).status).toBe(401);
	expect((await getMetrics(event('/api/metrics?format=csv', 'GET', jar()))).status).toBe(401);
	const host = await unlock();
	expect((await getMetrics(event('/api/metrics', 'GET', host))).status).toBe(200);
	expect((await getMetrics(event('/api/metrics?format=csv', 'GET', host))).status).toBe(200);
});

test('every unsafe method on every path is checked, so an encoded or unmatched path skips nothing', async () => {
	installApp();
	const resolve = async () => new Response('route ran');
	const run = (e: never) => handle({ event: e, resolve } as never);
	const host = await unlock();
	const evil = { origin: 'http://192.168.1.20:5999' };
	for (const [path, method] of [
		['/%61pi/leave', 'POST'],
		['/%61pi/delete-media', 'POST'],
		['/api/%64elete-media', 'POST'],
		['/%61pi/join', 'POST'],
		['/API/settings', 'PUT'],
		['/api%2Fsettings', 'PUT'],
		['/api/x/../host', 'DELETE'],
		['/%2561pi/leave', 'POST'],
		['/not-a-route', 'POST']
	] as const) {
		// Another port on this machine is same-site, so it carries the host's cookie: refused by Origin.
		expect((await run(event(path, method, host, { mediaId: 'm1' }, evil))).status, path).toBe(403);
		// A no-cors simple POST: a body and no Content-Type at all.
		const noType = event(path, method, host, '{"mediaId":"m1"}', { origin: ORIGIN });
		(noType as unknown as { request: Request }).request.headers.delete('content-type');
		expect((await run(noType)).status, path).toBe(415);
	}
});

test('a route refuses a body that is not application/json even without the hook', async () => {
	installApp();
	const host = await unlock();
	const req = event('/api/admin/library/m1', 'PATCH', host, '{"title":"x"}');
	(req as unknown as { request: Request }).request.headers.delete('content-type');
	await expect(rename({ ...(req as object), params: { mediaId: 'm1' } } as never)).rejects.toMatchObject({
		status: 415
	});
	await expect(
		putGlobal(event('/api/admin/network', 'PUT', host, '{}', { 'content-type': 'text/plain' }))
	).rejects.toMatchObject({ status: 415 });
});

test('POST /api/admin/session answers a null body with 400, and wrong keys never lock the right one out', async () => {
	installApp();
	expect((await hostPost(event('/api/admin/session', 'POST', jar(), 'null'))).status).toBe(400);
	for (let i = 0; i < 20; i++)
		expect((await hostPost(event('/api/admin/session', 'POST', jar(), { key: 'x' }))).status).toBe(401);
	// A guest behind the admin's NAT cannot lock the admin out.
	expect((await hostPost(event('/api/admin/session', 'POST', jar(), { key: KEY }))).status).toBe(200);
});

test('the host bulk route answers a malformed body with 400, not a 500', async () => {
	installApp();
	const host = await unlock();
	for (const body of [
		'null',
		{ action: '__proto__', mediaIds: ['m1'] },
		{ action: 'keep', mediaIds: [] },
		{ action: 'keep', mediaIds: 'm1' },
		{ action: 'keep', mediaIds: [''] },
		{ action: 'keep', mediaIds: ['x'.repeat(129)] },
		{ action: 'keep', mediaIds: Array.from({ length: 5001 }, (_, i) => `m${i}`) }
	])
		expect(
			(await bulk(event('/api/admin/library/bulk', 'POST', host, body))).status,
			JSON.stringify(body).slice(0, 60)
		).toBe(400);
});

test('the hook refuses another site and a non-JSON body', async () => {
	installApp();
	const resolve = async () => new Response('route ran');
	const run = (e: never) => handle({ event: e, resolve } as never);
	const host = await unlock();

	const csrf = await run(event('/api/admin/network', 'PUT', host, {}, { origin: 'http://192.168.1.99' }));
	expect(csrf.status).toBe(403);
	const form = await run(
		event('/api/admin/network', 'PUT', host, undefined, {
			origin: ORIGIN,
			'content-type': 'text/plain',
			'content-length': '2'
		})
	);
	expect(form.status).toBe(415);
	expect(await (await run(event('/api/admin/network', 'PUT', host, {}, { origin: ORIGIN }))).text()).toBe('route ran');
	// Reads stay open: the phones render the settings they cannot change.
	expect(await (await run(event('/api/settings', 'GET', jar()))).text()).toBe('route ran');
});
