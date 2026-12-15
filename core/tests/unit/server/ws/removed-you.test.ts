// ENC-API-067 (D-24): over the real room and TV channels, a removed phone hears `room.removed-you {by}` before any
// delta of its removal, at once rather than after the coalescing window; then its socket is closed. Another phone hears
// the removal and no `room.removed-you`.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import type { ClientEvent } from '$lib/contract';
import { socketSingerId, type SocketData, type Ws } from '$lib/server/ws/socket-data';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-067-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { removePerson } = await import('$lib/server/singers/remove');

type Delta = { type: string; by?: { singerId: string } };
type Frame = { t?: string; rev?: number; d?: Delta[] } & Record<string, unknown>;
interface Client {
	ws: WebSocket;
	frames: Frame[];
	closed: boolean;
}

const app = getApp();
const people = {
	maya: app.singers.create('Maya', 1, app.now(), app.activeRoomId),
	theo: app.singers.create('Theo', 2, app.now(), app.activeRoomId)
};
let server: Server<SocketData>;
let maya: Client;
let theo: Client;
/** What the core did to each phone's socket, in order, as it did it: each frame it sent, and its close. */
const wire: Record<'maya' | 'theo', string[]> = { maya: [], theo: [] };
const serverSide = new Set<Ws>();

/** Records a server socket's sends and its close, so the test reads when they happened, not how long they took. */
function record(ws: Ws, log: string[]): void {
	const send = ws.send.bind(ws);
	const close = ws.close.bind(ws);
	ws.send = (data, compress) => {
		log.push(String(data));
		return send(data, compress);
	};
	ws.close = (code, reason) => {
		log.push('close');
		close(code, reason);
	};
}

function serve() {
	const tvc = createTvChannel(app);
	const room = createRoomChannel(app, tvc);
	const s = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const who = people[new URL(req.url).searchParams.get('as') as 'maya' | 'theo'];
			const data: SocketData = {
				role: 'phone',
				singerId: socketSingerId('phone', who.id),
				sessionToken: who.sessionToken,
				roomId: app.activeRoomId
			};
			return srv.upgrade(req, { data }) ? undefined : new Response('no upgrade', { status: 400 });
		},
		websocket: {
			open(ws: Ws) {
				serverSide.add(ws);
				record(ws, wire[ws.data.sessionToken === people.maya.sessionToken ? 'maya' : 'theo']);
				room.open(ws);
				room.join(ws);
				tvc.open(ws);
				room.present(ws);
			},
			message(ws: Ws, raw) {
				const decoded: unknown = JSON.parse(String(raw));
				const deps = room.depsFor(ws);
				if (room.envelope(ws, decoded, deps) || decoded === null || typeof decoded !== 'object') return;
				tvc.message(ws, decoded as ClientEvent, deps);
			},
			// As server.ts: a pong keeps the TV's link up past `TV_SILENT_MS` (#5736).
			pong: (ws: Ws) => tvc.ponged(ws),
			close(ws: Ws) {
				tvc.close(ws);
				room.close(ws);
			}
		}
	});
	room.bind(s);
	return s;
}

async function connect(as: string): Promise<Client> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?as=${as}`);
	const client: Client = { ws, frames: [], closed: false };
	ws.onmessage = (m) => client.frames.push(JSON.parse(String(m.data)) as Frame);
	ws.onclose = () => (client.closed = true);
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error(`socket ${as} did not open`));
	});
	ws.send(JSON.stringify({ t: 'hello' }));
	await until(() => client.frames.some((f) => f.t === 'snapshot'));
	return client;
}

async function until(ok: () => boolean, ms = 3_000): Promise<void> {
	const deadline = Date.now() + ms;
	while (!ok()) {
		if (Date.now() > deadline) throw new Error('timed out');
		await Bun.sleep(5);
	}
}

beforeAll(async () => {
	server = serve();
	maya = await connect('maya');
	theo = await connect('theo');
	// Send the join's own frames now, not when their window ends, so what follows is the removal's alone.
	for (const ws of serverSide) ws.data.frames?.flush();
});

afterAll(() => {
	maya?.ws.close();
	theo?.ws.close();
	void server?.stop(true);
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

test('the removed socket receives room.removed-you before any other delta, then is closed', async () => {
	const theoFrom = theo.frames.length;
	const mayaFrom = maya.frames.length;
	const wireFrom = wire.theo.length;
	expect(removePerson(app, app.activeRoomId, { singerId: people.maya.id }, people.theo.id)).toMatchObject({
		undo: expect.any(String)
	});
	// At once, not after the 250 ms window: before removePerson has even returned, so no timer could have sent it.
	// Read on the server's side of the socket, this holds however slow the host, where a wall-clock bound did not.
	const sentInCall = wire.theo.slice(wireFrom);
	expect(sentInCall.indexOf('close'), 'closed in the same call, after a frame sent first').toBeGreaterThan(0);
	const first = JSON.parse(sentInCall[0]!) as Frame;
	expect(first?.t).toBe('delta');
	expect(first?.d?.[0]).toEqual({ type: 'room.removed-you', by: { singerId: people.maya.id } });

	// #5667: a delta the core sent before the removal can still be on the wire here, so the client's frames are read
	// from the removal's own rev on, not from when the call began.
	const sinceRemoval = (c: Client) =>
		c.frames.slice(c === theo ? theoFrom : mayaFrom).filter((f) => f.t === 'delta' && f.rev! >= first.rev!);
	await until(() => theo.closed);
	expect(sinceRemoval(theo)[0]?.d?.[0]).toEqual({ type: 'room.removed-you', by: { singerId: people.maya.id } });

	await until(() => sinceRemoval(maya).length > 0);
	const mayaHeard = sinceRemoval(maya).flatMap((f) => f.d ?? []);
	expect(mayaHeard.some((d) => d.type === 'room.removed-you')).toBe(false);
});
