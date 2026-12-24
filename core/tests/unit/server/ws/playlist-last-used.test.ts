// AT-BE-08 (ENC-NGBE-007, NEW-07): a song added from a playlist moves that playlist first on You and on Playlists. The
// real room channel, served by Bun on a loopback port; the add is the phone's own `line.add` naming the playlist.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE, type Media } from '$lib/contract';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = { data: process.env.DATA_DIR };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-pl-used-'));
process.env.DATA_DIR = dataDir;
const { ownApp, bootPassesDone } = await import('../own-app');
ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');

let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
let ana: { id: string; sessionToken: string };
let phone: WebSocket;
let socket: Ws | undefined;
const acks: string[] = [];

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: `ref-${id}`,
	title: id,
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

beforeAll(async () => {
	const app = getApp();
	app.rooms.start(app.activeRoomId, app.now());
	room = createRoomChannel(app, createTvChannel(app));
	ana = app.singers.create('Ana', 1, app.now(), app.activeRoomId);
	for (const id of ['pl1', 'pl2']) {
		app.mediaById.set(id, media(id));
		app.media.upsert(app.mediaById.get(id)!);
	}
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
				socket = ws;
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
	phone = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
	phone.onmessage = (m) => {
		const f = JSON.parse(String(m.data)) as { t?: string; opId?: string };
		if (f.t === 'ack' && f.opId) acks.push(f.opId);
	};
	await new Promise<void>((resolve, reject) => {
		phone.onopen = () => resolve();
		phone.onerror = () => reject(new Error('the socket did not open'));
	});
	phone.send(JSON.stringify({ t: 'hello' }));
	await bootPassesDone(app);
});

afterAll(() => {
	const app = getApp();
	app.state.hydrate([], null);
	for (const id of ['pl1', 'pl2']) app.mediaById.delete(id);
	phone?.close();
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

test('AT-BE-08: a song added from the older playlist moves it first; another singer’s playlist id moves nothing', async () => {
	const app = getApp();
	const owner = { singerId: ana.id, personId: null };
	const older = app.playlists.create(owner, 'Older', app.now() - 2000);
	const newer = app.playlists.create(owner, 'Newer', app.now() - 1000);
	const ben = app.singers.create('Ben', 2, app.now(), app.activeRoomId);
	const bens = app.playlists.create({ singerId: ben.id, personId: null }, 'Ben’s', app.now() - 3000);
	const names = () => app.playlists.listFor(owner).map((p) => p.name);
	expect(names()).toEqual(['Newer', 'Older']);

	const add = async (opId: string, songId: string, playlistId: string) => {
		const op = { op: 'line.add', turnId: `t-${opId}`, songId, playlistId };
		room.envelope(socket!, { t: 'cmd', opId, op } as never, room.depsFor(socket!));
		const deadline = Date.now() + 2_000;
		while (!acks.includes(opId)) {
			if (Date.now() > deadline) throw new Error(`${opId} was never acked`);
			await Bun.sleep(5);
		}
	};
	await add('op-1', 'pl1', older.id);
	expect(names()).toEqual(['Older', 'Newer']);
	// Ben's list is his: naming it from Ana's socket queues the song and moves nothing of his.
	await add('op-2', 'pl2', bens.id);
	expect(app.playlists.get({ singerId: ben.id, personId: null }, bens.id)?.lastUsedAt).toBeNull();
	expect(names()).toEqual(['Older', 'Newer']);
	expect(newer.lastUsedAt).toBeNull();
});
