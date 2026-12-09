// #4245: one broadcast reads the room's settings and its `rooms` row once each, however many things ask for them.
// Counted on the SQLite handle itself, around a room broadcast to real phones on a loopback port.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import type { Database } from 'bun:sqlite';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';
import type { Media, QueueEntry } from '$lib/contract';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = { data: process.env.DATA_DIR };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-sql-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp, roomSyncOf } = await import('$lib/server/app');
const { readScope } = await import('$lib/server/db/read-scope');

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

test('a published line change reads the settings rows and the rooms row once each', () => {
	const app = getApp();
	// A line with a song on stage and one waiting, so ordering, Up next and the stage all read the room.
	for (const id of ['m1', 'm2'])
		app.mediaById.set(id, {
			id,
			source: 'youtube',
			sourceRef: id,
			title: id,
			durationSec: 200,
			stemStatus: 'ready'
		} as Media);
	const [a, b] = getApp().singers.listPublic(app.activeRoomId);
	app.state.applyQueueOp({ op: 'line.add', entry: entry('q1', a.id, 'm1') });
	app.state.applyQueueOp({ op: 'line.add', entry: entry('q2', b.id, 'm2') });
	app.state.setPlayback({ currentEntryId: 'q1', isPlaying: true, positionSec: 10 });
	const event = roomSyncOf(app);
	const seen = statementsOf(() => app.publish(event));
	if (process.env.SQL_REPORT)
		for (const [sql, n] of [...seen].sort((x, y) => y[1] - x[1])) console.log(n, sql.slice(0, 140));
	for (const table of ['room_settings', 'global_settings', 'model_profile', 'rooms'])
		expect({ table, reads: on(seen, table) }).toEqual({ table, reads: 1 });
});

test('a broadcast the room channel starts itself, not a hub publish, reads them once each too', () => {
	const app = getApp();
	// `roomChanged` (a host's room change, D-02) broadcasts from the channel: no app.publish, so no publish's scope.
	const seen = statementsOf(() => app.roomChanged?.());
	if (process.env.SQL_REPORT)
		for (const [sql, n] of [...seen].sort((x, y) => y[1] - x[1])) console.log(n, sql.slice(0, 140));
	for (const table of ['room_settings', 'global_settings', 'model_profile', 'rooms'])
		expect({ table, reads: on(seen, table) }).toEqual({ table, reads: 1 });
});

test("a reaction's broadcast, which no publish or roomChanged scopes, reads the room's rows once in its own", () => {
	const app = getApp();
	// Bo cheers Ana's song, on stage since the first test. The react op reads the room's settings once itself, outside
	// the broadcast; everything the broadcast builds reads each row once more.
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
	for (const [table, reads] of [
		['room_settings', 2],
		['global_settings', 1],
		['model_profile', 1],
		['rooms', 1]
	] as const)
		expect({ table, reads: on(seen, table) }).toEqual({ table, reads });
});

test("a phone's arrival, which refreshes who is here, reads the room's settings and its rooms row once each", () => {
	const app = getApp();
	// A join's `present` and every beat run this; it reads the grace, sweeps the code and may broadcast the roster.
	const seen = statementsOf(() => app.refreshMembership?.());
	for (const table of ['room_settings', 'rooms'])
		expect({ table, reads: on(seen, table) }).toEqual({ table, reads: 1 });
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

test('an awaited scope keeps nothing past its first await: a write made meanwhile is read back', async () => {
	const app = getApp();
	const id = app.activeRoomId;
	const client = (app.db as unknown as { $client: Database }).$client;
	app.rooms.clearStarted(id);
	let after: number | null = 0;
	const pending = readScope(async () => {
		expect(app.rooms.startedAt(id)).toBeNull();
		await Bun.sleep(1);
		after = app.rooms.startedAt(id);
	});
	// Written past the repositories, so nothing clears a kept row: only the scope having ended can.
	client.query('UPDATE rooms SET started_at = 4321 WHERE id = ?').run(id);
	await pending;
	expect(after).toBe(4321);
	app.rooms.clearStarted(id);
});

test('outside a publish every read still goes to SQLite, and a write in one is read back', () => {
	const app = getApp();
	const id = app.activeRoomId;
	const twice = statementsOf(() => {
		app.rooms.startedAt(id);
		app.rooms.startedAt(id);
	});
	expect(on(twice, 'rooms')).toBe(2);
	readScope(() => {
		app.rooms.startedAt(id);
		app.rooms.start(id, 1234);
		expect(app.rooms.startedAt(id)).toBe(1234);
		app.settings.getRoom(id);
		app.settings.setRoom({ songsPerGuest: 5 }, id);
		expect(app.settings.getRoom(id).songsPerGuest).toBe(5);
	});
});
