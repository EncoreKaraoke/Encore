// #4245, #4346: once kept, the room's settings and its `rooms` row are not read again by a broadcast, however many
// things ask for them and whichever path starts it. Counted on the SQLite handle itself, around a room broadcast to
// real phones on a loopback port.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { unstartParty } from '$lib/server/db/test-db';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import type { Database } from 'bun:sqlite';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry } from '$lib/contract';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = { data: process.env.DATA_DIR };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-sql-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp, roomSyncOf } = await import('$lib/server/app');
const KEPT = ['room_settings', 'global_settings', 'model_profile', 'rooms'] as const;

const entry = (id: string, singerId: string, mediaId: string): QueueEntry => ({
	id,
	mediaId,
	singerId,
	status: 'queued',
	rotationSeq: 0,
	addedAt: Date.now()
});
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');

let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
const clients: WebSocket[] = [];
/** Each phone's socket on the server, by its singer. */
const sockets = new Map<string, Ws>();

beforeAll(async () => {
	const app = getApp();
	room = createRoomChannel(app, createTvChannel(app));
	const singers = ([1, 2, 3] as const).map((slot) => app.singers.create(`P${slot}`, slot, app.now(), app.activeRoomId));
	server = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const s = singers[Number(new URL(req.url).searchParams.get('i'))];
			const data: SocketData = {
				role: 'phone',
				singerId: s.id,
				sessionToken: s.sessionToken,
				roomId: app.activeRoomId
			};
			return srv.upgrade(req, { data }) ? undefined : new Response('no upgrade', { status: 400 });
		},
		websocket: {
			open(ws: Ws) {
				sockets.set(ws.data.singerId!, ws);
				room.open(ws);
				room.join(ws);
				room.present(ws);
			},
			message(ws: Ws, raw) {
				room.envelope(ws, JSON.parse(String(raw)), room.depsFor(ws));
			},
			close(ws: Ws) {
				room.close(ws);
			}
		}
	});
	room.bind(server);
	for (let i = 0; i < singers.length; i++) {
		const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?i=${i}`);
		clients.push(ws);
		let heard = false;
		ws.onmessage = () => (heard = true);
		await new Promise<void>((resolve) => (ws.onopen = () => resolve()));
		ws.send(JSON.stringify({ t: 'hello' }));
		for (const until = Date.now() + 5_000; !heard && Date.now() < until;) await Bun.sleep(10);
		expect(heard).toBe(true);
	}
});

afterAll(() => {
	for (const ws of clients) ws.close();
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

/** Every statement `run` prepares, by its SQL. */
function statementsOf(run: () => void): Map<string, number> {
	const client = (getApp().db as unknown as { $client: Database }).$client;
	const prepare = client.prepare.bind(client);
	const query = client.query.bind(client);
	const seen = new Map<string, number>();
	const count = (sql: string) => seen.set(sql, (seen.get(sql) ?? 0) + 1);
	client.prepare = ((sql: string, ...rest: unknown[]) => (count(sql), prepare(sql, ...(rest as [])))) as typeof prepare;
	client.query = ((sql: string) => (count(sql), query(sql))) as typeof query;
	try {
		run();
	} finally {
		client.prepare = prepare;
		client.query = query;
	}
	return seen;
}

const on = (seen: Map<string, number>, table: string) =>
	[...seen].filter(([sql]) => new RegExp(`from "${table}"`).test(sql)).reduce((n, [, c]) => n + c, 0);

test('a published line change reads none of the kept rows', () => {
	const app = getApp();
	// A line with a song on stage and one waiting, so ordering, Up next and the stage all read the room.
	// Each song's row too, not only the cache: a turn whose song has no row fails the save's foreign key, and the
	// write-behind flush would retry it forever, into the files that run after this one.
	for (const id of ['m1', 'm2']) {
		const song: Media = {
			id,
			source: 'youtube',
			sourceRef: id,
			title: id,
			durationSec: 200,
			stemStatus: 'ready',
			lyricsStatus: 'ready',
			songProfile: EMPTY_SONG_PROFILE
		};
		app.media.upsert(song);
		app.mediaById.set(id, song);
	}
	const [a, b] = getApp().singers.listPublic(app.activeRoomId);
	app.state.applyQueueOp({ op: 'line.add', entry: entry('q1', a.id, 'm1') });
	app.state.applyQueueOp({ op: 'line.add', entry: entry('q2', b.id, 'm2') });
	app.state.setPlayback({ currentEntryId: 'q1', isPlaying: true, positionSec: 10 });
	// The first publish may read each row once, to keep it; the next one reads none.
	app.publish(roomSyncOf(app));
	const event = roomSyncOf(app);
	const seen = statementsOf(() => app.publish(event));
	if (process.env.SQL_REPORT)
		for (const [sql, n] of [...seen].sort((x, y) => y[1] - x[1])) console.log(n, sql.slice(0, 140));
	for (const table of KEPT) expect({ table, reads: on(seen, table) }).toEqual({ table, reads: 0 });
});

test('a broadcast the room channel starts itself, not a hub publish, reads none of them either', () => {
	const app = getApp();
	// `roomChanged` (a host's room change, D-02) broadcasts from the channel, with no app.publish around it.
	const seen = statementsOf(() => app.outbox.roomChanged());
	for (const table of KEPT) expect({ table, reads: on(seen, table) }).toEqual({ table, reads: 0 });
});

test("a reaction's broadcast, outside any publish or roomChanged, reads none of them", () => {
	const app = getApp();
	// Bo cheers Ana's song, on stage since the first test: the react op and its broadcast, each asking for the room.
	const [, b] = app.singers.listPublic(app.activeRoomId);
	const ws = sockets.get(b.id)!;
	const sent: string[] = [];
	const send = ws.send.bind(ws);
	ws.send = ((data: string) => (sent.push(String(data)), send(data))) as typeof ws.send;
	let seen: Map<string, number>;
	try {
		seen = statementsOf(() =>
			room.envelope(
				ws,
				{ t: 'cmd', opId: 'op-cheer', op: { op: 'react', turnId: 'q1', kind: 'clap' } },
				room.depsFor(ws)
			)
		);
	} finally {
		ws.send = send;
	}
	expect(sent.some((s) => s.includes('"ack"') && s.includes('op-cheer'))).toBe(true);
	for (const table of KEPT) expect({ table, reads: on(seen, table) }).toEqual({ table, reads: 0 });
});

test('a reaction builds no room: past its own checks and the cheer it writes, it reads nothing', () => {
	const app = getApp();
	// Bo cheers again, with a kind of their own, so the cheer is counted and broadcast.
	const [, b] = app.singers.listPublic(app.activeRoomId);
	const ws = sockets.get(b.id)!;
	const sent: string[] = [];
	const send = ws.send.bind(ws);
	ws.send = ((data: string) => (sent.push(String(data)), send(data))) as typeof ws.send;
	let seen: Map<string, number>;
	try {
		seen = statementsOf(() =>
			room.envelope(
				ws,
				{ t: 'cmd', opId: 'op-love', op: { op: 'react', turnId: 'q1', kind: 'love' } },
				room.depsFor(ws)
			)
		);
	} finally {
		ws.send = send;
	}
	if (process.env.SQL_REPORT) for (const [sql, n] of seen) console.log(n, sql.slice(0, 140));
	expect(sent.some((s) => s.includes('"ack"') && s.includes('op-love'))).toBe(true);
	expect([...seen.keys()].filter((sql) => /^\s*select/i.test(sql))).toEqual([]);
});

test("a phone's arrival, which refreshes who is here, reads none of them", () => {
	const app = getApp();
	// A join's `present` and every beat run this; it reads the grace, sweeps the code and may broadcast the roster.
	const seen = statementsOf(() => app.outbox.refreshMembership());
	for (const table of KEPT) expect({ table, reads: on(seen, table) }).toEqual({ table, reads: 0 });
});

test("a publish whose sink moves One more song's turn reads the moved turn, not the kept row", () => {
	const app = getApp();
	const id = app.activeRoomId;
	const [a] = app.singers.listPublic(id);
	// The turn One more song names has left the line, so the sink's `settleEndAfter` moves it to the waiting q2.
	app.rooms.setEndAfter(id, { turnId: 'gone', bySingerId: a.id, at: 1 });
	const endAfter = app.rooms.endAfter.bind(app.rooms);
	const seen: (string | undefined)[] = [];
	app.rooms.endAfter = (room) => {
		const v = endAfter(room);
		seen.push(v?.turnId);
		return v;
	};
	try {
		app.publish(roomSyncOf(app));
	} finally {
		app.rooms.endAfter = endAfter;
	}
	expect(seen[0]).toBe('gone');
	expect(seen.slice(1).length).toBeGreaterThan(0);
	expect(new Set(seen.slice(1))).toEqual(new Set(['q2']));
	app.rooms.setEndAfter(id, null);
});

test("a write past the repositories, between two of the app's reads a tick apart, is read back", async () => {
	const app = getApp();
	const id = app.activeRoomId;
	const client = (app.db as unknown as { $client: Database }).$client;
	app.nights.nightOf(id, app.now());
	unstartParty(app.db, id);
	expect(app.rooms.startedAt(id)).toBeNull();
	await Bun.sleep(1);
	client.query("UPDATE nights SET party_started_at = 4321 WHERE room_id = ? AND status != 'closed'").run(id);
	expect(app.rooms.startedAt(id)).toBe(4321);
	unstartParty(app.db, id);
});

test('the line these tests queued saves: no flush is left retrying into the next file', () => {
	expect(() => getApp().state.flushNow()).not.toThrow();
});
