// #4740 on the socket: a phone online through End the night's close still holds last night's singer on its socket. Its
// ops are refused `not_joined`, as its HTTP calls are, until Join again gives it tonight's singer. The real room channel,
// served by Bun on a loopback port.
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
const dataDir = mkdtempSync(join(tmpdir(), 'enc-closed-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');

type Who = 'ana' | 'jo';
type Frame = { t?: string; opId?: string; code?: string };

let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
const singers = {} as Record<Who, { id: string; sessionToken: string }>;
const sockets: Partial<Record<Who, { client: WebSocket; server?: Ws; sent: Frame[] }>> = {};

async function connect(who: Who) {
	const p = { client: new WebSocket(`ws://127.0.0.1:${server.port}/ws?as=${who}`), sent: [] as Frame[] };
	sockets[who] = p;
	await new Promise<void>((resolve, reject) => {
		p.client.onopen = () => resolve();
		p.client.onerror = () => reject(new Error(`${who}'s socket did not open`));
	});
	return p as Required<typeof p> & { server: Ws };
}

beforeAll(async () => {
	const app = getApp();
	app.rooms.start(app.activeRoomId, app.now()); // past H-03's Start the party (CLN-001)
	app.mediaById.set('m1', {
		id: 'm1',
		source: 'youtube',
		sourceRef: 'x',
		title: 'm1',
		durationSec: 100,
		stemStatus: 'ready',
		lyricsStatus: 'ready',
		instrumentalRef: 'derived/stems/m1-instrumental.flac',
		songProfile: EMPTY_SONG_PROFILE
	});
	app.media.indexRow(app.mediaById.get('m1')!);
	room = createRoomChannel(app, createTvChannel(app));
	singers.ana = app.singers.create('Ana', 1, app.now() - 10_000, app.activeRoomId);
	server = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const who = new URL(req.url).searchParams.get('as') as Who;
			const data: SocketData = {
				role: 'phone',
				singerId: singers[who].id,
				sessionToken: singers[who].sessionToken,
				roomId: app.activeRoomId
			};
			return srv.upgrade(req, { data }) ? undefined : new Response('no upgrade', { status: 400 });
		},
		websocket: {
			open(ws: Ws) {
				room.open(ws);
				room.join(ws);
				room.present(ws);
				const p = Object.values(sockets).find((x) => x && !x.server);
				if (!p) return;
				p.server = ws;
				const send = ws.send.bind(ws);
				ws.send = ((data: string) => (p.sent.push(JSON.parse(data) as Frame), send(data))) as typeof ws.send;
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
});

afterAll(() => {
	for (const p of Object.values(sockets)) p?.client.close();
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

/** One line add from this socket, with the job hooks off; the answer it was sent. */
function add(p: { server: Ws; sent: Frame[] }, opId: string, turnId: string): Frame | undefined {
	const deps: HubDeps = {
		...room.depsFor(p.server),
		prepareAdd: undefined,
		onEntryAdded: undefined,
		recordAdd: undefined
	};
	room.envelope(p.server, { t: 'cmd', opId, op: { op: 'line.add', turnId, songId: 'm1' } }, deps);
	return p.sent.find((f) => f.opId === opId);
}

test('after the close, last night’s socket is refused not_joined and adds nothing; tonight’s singer adds', async () => {
	const app = getApp();
	const ana = await connect('ana');
	app.nights.close(app.activeRoomId, app.now() - 5_000, null);
	expect(add(ana, 'op-ana', 'e-ana')).toEqual({ t: 'reject', opId: 'op-ana', code: 'not_joined' });
	expect(app.state.entries.some((e) => e.id === 'e-ana')).toBe(false);

	singers.jo = app.singers.create('Jo', 4, app.now(), app.activeRoomId);
	const jo = await connect('jo');
	expect(add(jo, 'op-jo', 'e-jo')).toMatchObject({ t: 'ack', opId: 'op-jo' });
	expect(app.state.entries.some((e) => e.id === 'e-jo')).toBe(true);
});
