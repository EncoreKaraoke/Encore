// D-08, ruling R3 (#2326): a replayed op gets its original answer back. The op ledger already applies an `opId` once;
// a resend of an op that was applied and acked now gets that first `ack` again, the same `rev` and the same Undo token,
// even after the room's rev has moved on. The real room channel, served by Bun on a loopback port.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE, type Media } from '$lib/contract';
import type { HubDeps } from '$lib/server/realtime/hub';
import { seedRows } from '$lib/server/db/test-db';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = { data: process.env.DATA_DIR };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-replay-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');

type Frame = { t?: string; opId?: string; rev?: number; undo?: unknown; code?: string };

let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
let ana: { id: string; sessionToken: string };
let ben: { id: string; sessionToken: string };
let client: WebSocket;
let serverWs: Ws | undefined;
const frames: Frame[] = [];

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

beforeAll(async () => {
	const app = getApp();
	seedRows(app.db, { media: ['m1', 'm2', 'm3'] });
	room = createRoomChannel(app, createTvChannel(app));
	ana = app.singers.create('Ana', 1, app.now(), app.activeRoomId);
	ben = app.singers.create('Ben', 2, app.now(), app.activeRoomId);
	server = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const data: SocketData = {
				role: 'phone',
				singerId: ana.id,
				sessionToken: ana.sessionToken,
				roomId: app.activeRoomId
			};
			return srv.upgrade(req, { data }) ? undefined : new Response('no upgrade', { status: 400 });
		},
		websocket: {
			open(ws: Ws) {
				room.open(ws);
				room.join(ws);
				room.present(ws);
				serverWs = ws;
			},
			message() {},
			close(ws: Ws) {
				room.close(ws);
			}
		}
	});
	room.bind(server);
	client = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
	client.onmessage = (m) => void frames.push(JSON.parse(String(m.data)) as Frame);
	await new Promise<void>((resolve, reject) => {
		client.onopen = () => resolve();
		client.onerror = () => reject(new Error('the socket did not open'));
	});
	await Bun.sleep(50);
});

afterAll(() => {
	// One process may run other room tests after this one, on the same app: leave its line empty, nothing on stage.
	getApp().state.hydrate([], null);
	client?.close();
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

async function ackOf(opId: string, n = 1): Promise<Frame[]> {
	for (let i = 0; i < 50; i++) {
		const got = frames.filter((f) => f.opId === opId);
		if (got.length >= n) return got;
		await Bun.sleep(20);
	}
	return frames.filter((f) => f.opId === opId);
}

test('D-08 (R3): a replayed line op gets its first ack back, the same rev and Undo token, and applies nothing', async () => {
	// Ben's turn first, then two of Ana's, and nothing playing (a song on stage would leave the player's timers running
	// for whatever room test runs next in this process). The room's own state: the ack's Undo token reads it.
	const state = getApp().state;
	state.hydrate(
		[
			{ id: 'e0', singerId: ben.id, mediaId: 'm1', status: 'queued', rotationSeq: 0, addedAt: 0 },
			{ id: 'e1', singerId: ana.id, mediaId: 'm1', status: 'queued', rotationSeq: 1, addedAt: 1 },
			{ id: 'e2', singerId: ana.id, mediaId: 'm1', status: 'queued', rotationSeq: 2, addedAt: 2 }
		],
		null
	);
	const deps: HubDeps = {
		...room.depsFor(serverWs!),
		state,
		// Still being made, so no op here can start the song and leave the player's timers on the process's one app.
		mediaById: new Map([['m1', { ...media('m1'), stemStatus: 'queued' as const }]]),
		prepareAdd: undefined,
		onEntryAdded: undefined,
		recordAdd: undefined
	};
	// Ana reorders her own two turns: undoable, and nobody else's turn moves, so no room notice is raised.
	const cmd = (opId: string, turnId: string, toIndex: number) =>
		room.envelope(serverWs!, { t: 'cmd', opId, op: { op: 'line.move', turnId, toIndex } }, deps);

	cmd('op-r1', 'e2', 1);
	const [first] = await ackOf('op-r1');
	expect(first).toMatchObject({ t: 'ack', opId: 'op-r1' });
	expect(first!.undo).toBeDefined();
	// Another change moves the room's rev on.
	cmd('op-r2', 'e1', 1);
	const [second] = await ackOf('op-r2');
	expect(second!.rev).toBeGreaterThan(first!.rev!);
	const ids = state.entries.map((e) => e.id);

	cmd('op-r1', 'e2', 1);
	const both = await ackOf('op-r1', 2);
	expect(both).toHaveLength(2);
	expect(both[1]).toEqual(first!);
	// Nothing applied again.
	expect(state.entries.map((e) => e.id)).toEqual(ids);
});

test('#5228: after a restart a resent op gets its first ack back and applies nothing; an op never received applies', async () => {
	const app = getApp();
	const state = app.state;
	state.hydrate(
		[
			{ id: 'k0', singerId: ben.id, mediaId: 'm1', status: 'queued', rotationSeq: 0, addedAt: 0 },
			// Ana's other songs, so her add of m1 is no duplicate (#5329).
			{ id: 'k1', singerId: ana.id, mediaId: 'm2', status: 'queued', rotationSeq: 1, addedAt: 1 },
			{ id: 'k2', singerId: ana.id, mediaId: 'm3', status: 'queued', rotationSeq: 2, addedAt: 2 }
		],
		null
	);
	const depsOn = (channel: typeof room): HubDeps => ({
		...channel.depsFor(serverWs!),
		state,
		mediaById: new Map([['m1', { ...media('m1'), stemStatus: 'queued' as const }]]),
		prepareAdd: undefined,
		onEntryAdded: undefined,
		recordAdd: undefined
	});
	const send = (channel: typeof room, opId: string, op: unknown) =>
		channel.envelope(serverWs!, { t: 'cmd', opId, op }, depsOn(channel));

	// Ana moves her later turn up, and adds one she then takes out again.
	send(room, 'op-k1', { op: 'line.move', turnId: 'k2', toIndex: 1 });
	const [moved] = await ackOf('op-k1');
	expect(moved).toMatchObject({ t: 'ack', opId: 'op-k1' });
	send(room, 'op-k2', { op: 'line.add', turnId: 'k3', songId: 'm1' });
	await ackOf('op-k2');
	send(room, 'op-k3', { op: 'line.remove', turnId: 'k3' });
	await ackOf('op-k3');
	// Ben's turn goes to the end, so a second apply of Ana's move would show.
	state.applyQueueOp({ op: 'line.move', id: 'k0', toIdx: 2 });
	const line = state.entries.map((e) => e.id);

	// Past the write-behind window, core restarts: a new channel on the same database, nothing in memory. Her phone
	// resends both, its acks lost.
	await Bun.sleep(300);
	const restarted = createRoomChannel(app, createTvChannel(app));
	send(restarted, 'op-k1', { op: 'line.move', turnId: 'k2', toIndex: 1 });
	send(restarted, 'op-k2', { op: 'line.add', turnId: 'k3', songId: 'm1' });
	const [again] = (await ackOf('op-k1', 2)).slice(1);
	// The first ack, less its Undo: the old process's token cannot verify any more (#5278).
	expect(moved!.undo).toBeDefined();
	const { undo: _, ...plain } = moved!;
	expect(again).toEqual(plain);
	expect((await ackOf('op-k2', 2)).map((f) => f.t)).toEqual(['ack', 'ack']);
	expect(state.entries.map((e) => e.id)).toEqual(line);

	// An op the old core never got is judged as new.
	send(restarted, 'op-k4', { op: 'line.move', turnId: 'k1', toIndex: 0 });
	expect((await ackOf('op-k4'))[0]).toMatchObject({ t: 'ack', opId: 'op-k4' });
	expect(state.entries.map((e) => e.id)[0]).toBe('k1');
});

test('a refused op keeps no answer, so it can be sent again and refused afresh', async () => {
	const deps = room.depsFor(serverWs!);
	room.envelope(serverWs!, { t: 'cmd', opId: 'op-x1', op: { op: 'line.move', turnId: 'nope', toIndex: 0 } }, deps);
	room.envelope(serverWs!, { t: 'cmd', opId: 'op-x1', op: { op: 'line.move', turnId: 'nope', toIndex: 0 } }, deps);
	const got = await ackOf('op-x1', 2);
	expect(got.map((f) => f.t)).toEqual(['reject', 'reject']);
});

test("#4027: a replay tagged with a night that has ended is refused room_ended and applies nothing; tonight's applies", async () => {
	const app = getApp();
	const state = app.state;
	state.hydrate(
		[
			{ id: 'n0', singerId: ana.id, mediaId: 'm1', status: 'queued', rotationSeq: 0, addedAt: 0 },
			{ id: 'n1', singerId: ana.id, mediaId: 'm1', status: 'queued', rotationSeq: 1, addedAt: 1 }
		],
		null
	);
	const deps: HubDeps = {
		...room.depsFor(serverWs!),
		state,
		mediaById: new Map([['m1', { ...media('m1'), stemStatus: 'queued' as const }]]),
		prepareAdd: undefined,
		onEntryAdded: undefined,
		recordAdd: undefined
	};
	const move = (opId: string, nightId: string) =>
		room.envelope(serverWs!, { t: 'cmd', opId, op: { op: 'line.move', turnId: 'n1', toIndex: 0 }, nightId }, deps);

	move('op-n-old', 'a-night-that-ended');
	const [old] = await ackOf('op-n-old');
	expect(old).toMatchObject({ t: 'reject', opId: 'op-n-old', code: 'room_ended' });
	expect(state.entries.map((e) => e.id)).toEqual(['n0', 'n1']);

	move('op-n-now', app.nights.nightOf(app.activeRoomId, app.now()));
	const [now] = await ackOf('op-n-now');
	expect(now).toMatchObject({ t: 'ack', opId: 'op-n-now' });
	expect(state.entries.map((e) => e.id)).toEqual(['n1', 'n0']);
});
