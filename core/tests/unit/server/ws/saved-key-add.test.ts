// AT-BE-04 (NEW-05, ENC-NGBE-003): a song's saved key and guide are what `line.add` queues it at, over the last
// performance's. The real room channel, served by Bun on a loopback port.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE } from '$lib/contract';
import type { HubDeps } from '$lib/server/realtime/hub';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = { data: process.env.DATA_DIR };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-saved-key-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');

type Frame = { t?: string; opId?: string; code?: string };

let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
let ana: { id: string; sessionToken: string };
const sock = { sent: [] as Frame[] } as { client: WebSocket; server?: Ws; sent: Frame[] };

beforeAll(async () => {
	const app = getApp();
	app.rooms.start(app.activeRoomId, app.now());
	for (const id of ['m1', 'm2']) {
		app.mediaById.set(id, {
			id,
			source: 'youtube',
			sourceRef: id,
			title: id,
			durationSec: 100,
			stemStatus: 'ready',
			lyricsStatus: 'ready',
			instrumentalRef: `derived/stems/${id}-instrumental.flac`,
			songProfile: EMPTY_SONG_PROFILE
		});
		app.media.upsert(app.mediaById.get(id)!);
	}
	room = createRoomChannel(app, createTvChannel(app));
	ana = app.singers.create('Ana', 1, app.now() - 10_000, app.activeRoomId);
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
				sock.server = ws;
				const send = ws.send.bind(ws);
				ws.send = ((data: string) => (sock.sent.push(JSON.parse(data) as Frame), send(data))) as typeof ws.send;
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
	sock.client = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
	await new Promise<void>((resolve, reject) => {
		sock.client.onopen = () => resolve();
		sock.client.onerror = () => reject(new Error('the socket did not open'));
	});
});

afterAll(() => {
	sock.client?.close();
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

/** One line add from Ana's socket, with the job hooks off; the answer it was sent. */
function add(opId: string, turnId: string, songId: string): Frame | undefined {
	const deps: HubDeps = {
		...room.depsFor(sock.server!),
		prepareAdd: undefined,
		onEntryAdded: undefined,
		recordAdd: undefined
	};
	room.envelope(sock.server!, { t: 'cmd', opId, op: { op: 'line.add', turnId, songId } }, deps);
	return sock.sent.find((f) => f.opId === opId);
}

test('AT-BE-04: a song set to key +2 queues at +2 with its saved guide; one never set queues at key 0', () => {
	const app = getApp();
	app.nights.prefs.set({ singerId: ana.id, personId: null }, 'm1', { keyShift: 2, guideLevel: 0.6 }, app.now());
	expect(add('op-1', 'e-1', 'm1')).toMatchObject({ t: 'ack', opId: 'op-1' });
	expect(app.state.entries.find((e) => e.id === 'e-1')).toMatchObject({ keyShift: 2, guideLevel: 0.6 });
	expect(add('op-2', 'e-2', 'm2')).toMatchObject({ t: 'ack', opId: 'op-2' });
	expect(app.state.entries.find((e) => e.id === 'e-2')).toMatchObject({ keyShift: 0 });
});
