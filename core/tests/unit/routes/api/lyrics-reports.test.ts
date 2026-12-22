// ENC-API-071 (D-29): guests report a song's lyrics through the real handlers; the admin lists and closes them.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { MediaRepository } from '$lib/server/media/repository';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { LyricsReports } from '$lib/server/songs/lyrics-reports-repository';
import { POST as report } from '$routes/api/songs/[mediaId]/lyrics-report/+server';
import { GET as listReports } from '$routes/api/admin/library/reports/+server';
import { POST as closeReport } from '$routes/api/admin/library/reports/[id]/close/+server';
import type { ApiError, ApiOk, LyricsReportRow, Media } from '$lib/contract';
import { routeEvent } from '../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const KEY = 'correct-horse-battery-staple-admin';
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

const song = (id: string, title: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'vid-' + id,
	title,
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready'
});

function installApp() {
	const db = migratedDb();
	const room = new RoomRepository(db).ensureActive(T0);
	let now = T0;
	const app = {
		db,
		// Boot's sidecar restore has ended unless a test says otherwise (#3451).
		restoring: false,
		restoringMedia: () => app.restoring,
		lyricsReports: new LyricsReports(db),
		activeRoomId: room.id,
		nights: { closedAt: () => null },
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		media: new MediaRepository(db),
		hostKey: new HostKey(new KeySessions(db), KEY),
		state: { entries: [] as Record<string, unknown>[] },
		now: () => now
	};
	app.media.upsert(song('m1', 'Valerie'));
	app.media.upsert(song('m2', 'Shallow'));
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const admin = jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) });
	return { app, admin, tick: (ms = 1000) => (now += ms) };
}
type App = ReturnType<typeof installApp>['app'];

function jar(initial: Record<string, string> = {}) {
	const values = new Map(Object.entries(initial));
	return { get: (n: string) => values.get(n), set: (n: string, v: string) => void values.set(n, v) };
}

function guest(app: App, name: string, personId: string | null = null) {
	return jar({ [SESSION_COOKIE]: app.singers.create(name, 1, T0, app.activeRoomId, personId).sessionToken });
}

function event(cookies: ReturnType<typeof jar>, params: Record<string, string>, body?: unknown, method = 'POST') {
	const request = new Request(new URL('/x', ORIGIN), {
		method,
		headers: { host: '192.168.1.20:3000', 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	return routeEvent({ request, url: new URL('/x', ORIGIN), cookies, params, route: { id: '/x' } }) as never;
}

async function answer(res: Response) {
	return { status: res.status, body: (await res.json()) as ApiOk<unknown> | ApiError };
}

test('D-29: a joined guest reports a song, and a second open report by the same person is 409 duplicate', async () => {
	const { app } = installApp();
	const theo = guest(app, 'Theo');
	expect(await answer(await report(event(theo, { mediaId: 'm1' }, { kind: 'timing', note: '  late  ' })))).toEqual({
		status: 200,
		body: { ok: true, data: {} }
	});
	expect(await answer(await report(event(theo, { mediaId: 'm1' }, { kind: 'words' })))).toEqual({
		status: 409,
		body: { ok: false, code: 'duplicate', retryable: false }
	});
	// Another song, or another guest on the same song, is a new report.
	expect((await report(event(theo, { mediaId: 'm2' }, { kind: 'other' }))).status).toBe(200);
	expect((await report(event(guest(app, 'Maya'), { mediaId: 'm1' }, { kind: 'words' }))).status).toBe(200);
});

test('a session from another room is not joined here: 401, and no report is opened', async () => {
	const { app } = installApp();
	const other = new RoomRepository(app.db).create(T0);
	const old = jar({ [SESSION_COOKIE]: app.singers.create('Theo', 1, T0, other.id).sessionToken });
	const res = await answer(await report(event(old, { mediaId: 'm1' }, { kind: 'words' })));
	expect(res).toEqual({ status: 401, body: { ok: false, code: 'not_joined', retryable: false } });
	expect((await report(event(guest(app, 'Theo'), { mediaId: 'm1' }, { kind: 'words' }))).status).toBe(200);
});

test("#4569: another singer's waiting Surprise is no song to report; its singer may still report it", async () => {
	const { app } = installApp();
	const theo = app.singers.create('Theo', 1, T0, app.activeRoomId);
	const ana = guest(app, 'Ana');
	app.state.entries.push({ id: 'e-1', singerId: theo.id, mediaId: 'm1', status: 'queued', surprise: true });
	const hers = await answer(await report(event(ana, { mediaId: 'm1' }, { kind: 'words' })));
	expect(hers.status).toBe(404);
	const his = jar({ [SESSION_COOKIE]: theo.sessionToken });
	expect((await report(event(his, { mediaId: 'm1' }, { kind: 'words' }))).status).toBe(200);
});

test('D-29: a kept person is one reporter across their nights', async () => {
	const { app } = installApp();
	const { person } = app.people.create('Jo', 1, T0);
	expect((await report(event(guest(app, 'Jo', person.id), { mediaId: 'm1' }, { kind: 'timing' }))).status).toBe(200);
	const nextNight = guest(app, 'Jo', person.id);
	expect((await report(event(nextNight, { mediaId: 'm1' }, { kind: 'timing' }))).status).toBe(409);
});

test('D-29: the request is checked: joined, a known kind, a note of 140 characters or fewer, a known song', async () => {
	const { app } = installApp();
	const theo = guest(app, 'Theo');
	const code = async (cookies: ReturnType<typeof jar>, params: Record<string, string>, body: unknown) => {
		const { status, body: b } = await answer(await report(event(cookies, params, body)));
		return [status, b.ok ? 'ok' : b.code];
	};
	expect(await code(jar(), { mediaId: 'm1' }, { kind: 'timing' })).toEqual([401, 'not_joined']);
	expect(await code(theo, { mediaId: 'm1' }, { kind: 'version' })).toEqual([400, 'bad_request']);
	expect(await code(theo, { mediaId: 'm1' }, { kind: 'timing', note: 7 })).toEqual([400, 'bad_request']);
	expect(await code(theo, { mediaId: 'm1' }, { kind: 'timing', note: 'x'.repeat(141) })).toEqual([400, 'bad_request']);
	expect(await code(theo, { mediaId: 'nope' }, { kind: 'timing' })).toEqual([404, 'not_found']);
	// While boot restores songs from their sidecars, a song not yet back may only be late: retry, not 404 (#3451).
	app.restoring = true;
	const early = await report(event(theo, { mediaId: 'nope' }, { kind: 'timing' }));
	expect([early.status, early.headers.get('retry-after')]).toEqual([503, '2']);
	expect(await early.json()).toEqual({ ok: false, code: 'starting', retryable: true });
	app.restoring = false;
	// 140 after trimming is allowed.
	expect(await code(theo, { mediaId: 'm1' }, { kind: 'timing', note: ` ${'x'.repeat(140)} ` })).toEqual([200, 'ok']);
});

test('D-29: the 140-character note limit counts code points, so an emoji is one character', async () => {
	const { app } = installApp();
	const status = async (mediaId: string, note: string) =>
		(await report(event(guest(app, 'Theo'), { mediaId }, { kind: 'other', note }))).status;
	// 140 microphones are 280 UTF-16 units but 140 characters.
	expect(await status('m1', '🎤'.repeat(140))).toBe(200);
	expect(await status('m2', '🎤'.repeat(141))).toBe(400);
});

test('#3632: the line the guest was on is stored trimmed and cut to 200 characters, and the inbox names it', async () => {
	const { app, admin, tick } = installApp();
	const send = async (mediaId: string, line: unknown) => {
		const res = await report(event(guest(app, 'Theo'), { mediaId }, { kind: 'timing', line }));
		tick();
		return res;
	};
	expect((await send('m1', 7)).status).toBe(400);
	expect((await send('m1', '  Every light in the room  ')).status).toBe(200);
	expect((await send('m2', '🎤'.repeat(201))).status).toBe(200);
	expect((await send('m2', '   ')).status).toBe(200);
	const { body } = await answer(await listReports(event(admin, {}, undefined, 'GET')));
	const lines = (body as ApiOk<{ items: LyricsReportRow[] }>).data.items.map((r) => r.line);
	expect(lines).toEqual([undefined, '🎤'.repeat(200), 'Every light in the room']);
});

test('D-29: a singer may write 10 reports a minute; the 11th is 429 rate_limited with Retry-After, one back every 6 s', async () => {
	const { app, tick } = installApp();
	const theo = guest(app, 'Theo');
	const send = () => report(event(theo, { mediaId: 'm1' }, { kind: 'timing' }));
	// Every attempt counts, a duplicate included: the first lands, the next nine are 409.
	const statuses: number[] = [];
	for (let i = 0; i < 10; i++) statuses.push((await send()).status);
	expect(statuses).toEqual([200, ...Array(9).fill(409)]);
	const limited = await send();
	expect(limited.status).toBe(429);
	expect(limited.headers.get('retry-after')).toBe('6');
	expect(await limited.json()).toEqual({ ok: false, code: 'rate_limited', retryable: true });
	// Another singer has their own bucket.
	expect((await report(event(guest(app, 'Maya'), { mediaId: 'm2' }, { kind: 'timing' }))).status).toBe(200);
	tick(6_000);
	expect((await send()).status).toBe(409);
	expect((await send()).status).toBe(429);
});

test('D-29: admin list and close require an admin session (401 not_joined otherwise)', async () => {
	installApp();
	const notAdmin = jar({ [ADMIN_COOKIE]: 'not-a-host-session-token-at-all-0000000000' });
	for (const cookies of [jar(), notAdmin]) {
		expect((await listReports(event(cookies, {}, undefined, 'GET'))).status).toBe(401);
		const closed = await answer(await closeReport(event(cookies, { id: 'r1' }, { reason: 'fixed' })));
		expect(closed).toEqual({ status: 401, body: { ok: false, code: 'not_joined', retryable: false } });
	}
});

test('D-29 / D-46: the admin sees open reports newest first, and a closed one leaves the inbox', async () => {
	const { app, admin, tick } = installApp();
	const theo = guest(app, 'Theo');
	await report(event(theo, { mediaId: 'm1' }, { kind: 'timing', note: 'late' }));
	tick();
	await report(event(theo, { mediaId: 'm2' }, { kind: 'wrong-song' }));
	const inbox = async () =>
		((await answer(await listReports(event(admin, {}, undefined, 'GET')))).body as ApiOk<{ items: LyricsReportRow[] }>)
			.data.items;
	const items = await inbox();
	expect(items.map((r) => [r.title, r.kind, r.note, r.by.name])).toEqual([
		['Shallow', 'wrong-song', undefined, 'Theo'],
		['Valerie', 'timing', 'late', 'Theo']
	]);
	expect(items[1]!.at).toBe(new Date(T0).toISOString());
	expect((await closeReport(event(admin, { id: items[0]!.id }, { reason: 'not-a-problem' }))).status).toBe(200);
	expect((await inbox()).map((r) => r.title)).toEqual(['Valerie']);
	// Closing again, or an unknown id, is 404; a bad reason is 400.
	expect((await closeReport(event(admin, { id: items[0]!.id }, { reason: 'fixed' }))).status).toBe(404);
	expect((await closeReport(event(admin, { id: 'nope' }, { reason: 'fixed' }))).status).toBe(404);
	expect((await closeReport(event(admin, { id: items[1]!.id }, { reason: 'meh' }))).status).toBe(400);
	// A closed report frees the song for a new one from the same person.
	expect((await report(event(theo, { mediaId: 'm2' }, { kind: 'words' }))).status).toBe(200);
});
