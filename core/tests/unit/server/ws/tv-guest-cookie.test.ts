// #2411 item 2 (#2320, D-21): a /tv in a browser that also joined as a guest carries that guest's session cookie. Over
// the real room and TV channels, its socket must hear nothing that is the guest's own: no `me`, no event sent to
// the guest's phones, no `me.patch`, and a Leave by the guest does not close the TV.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import type { ClientEvent } from '$lib/contract';
import { socketSingerId, type SocketData, type Ws } from '$lib/server/ws/socket-data';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-2411-'));
process.env.DATA_DIR = dataDir;
const { ownApp, bootPassesDone } = await import('../own-app');
ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');

type Frame = Record<string, unknown> & { t?: string; room?: Record<string, unknown> };
interface Client {
	ws: WebSocket;
	frames: Frame[];
	closed: boolean;
}

const app = getApp();
const ana = app.singers.create('Ana', 1, app.now(), app.activeRoomId);
let server: Server<SocketData>;
let phone: Client;
let tv: Client;

/** server.ts's handlers over the real channels; both sockets present Ana's cookie, as one browser would. */
function serve() {
	const tvc = createTvChannel(app);
	const room = createRoomChannel(app, tvc);
	const s = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const url = new URL(req.url);
			const role = url.searchParams.get('role') ?? 'phone';
			const data: SocketData = {
				role,
				// As server.ts: the cookie's singer, unless the socket is a TV.
				singerId: socketSingerId(role, ana.id),
				sessionToken: ana.sessionToken,
				roomId: app.activeRoomId,
				...(role === 'tv' && { tvId: 'tvA', joinOrigin: url.origin })
			};
			return srv.upgrade(req, { data }) ? undefined : new Response('no upgrade', { status: 400 });
		},
		websocket: {
			open(ws: Ws) {
				room.open(ws);
				if (tvc.refuseAtOpen(ws)) return;
				room.join(ws);
				tvc.open(ws);
				room.present(ws);
			},
			message(ws: Ws, raw) {
				const decoded: unknown = JSON.parse(String(raw));
				const deps = room.depsFor(ws);
				tvc.heard(ws);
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

async function connect(query: string): Promise<Client> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?${query}`);
	const client: Client = { ws, frames: [], closed: false };
	ws.onmessage = (m) => client.frames.push(JSON.parse(String(m.data)) as Frame);
	ws.onclose = () => (client.closed = true);
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error(`socket ${query} did not open`));
	});
	ws.send(JSON.stringify({ t: 'hello' }));
	await until(() => client.frames.some((f) => f.t === 'snapshot'));
	return client;
}

async function until(ok: () => boolean, ms = 3_000): Promise<void> {
	const deadline = Date.now() + ms;
	while (!ok()) {
		if (Date.now() > deadline) throw new Error('timed out');
		await Bun.sleep(10);
	}
}

beforeAll(async () => {
	server = serve();
	phone = await connect('role=phone');
	tv = await connect('role=tv');
	await bootPassesDone(app); // #5717: the boot pass's `queue:sync` is one such broadcast
});

afterAll(() => {
	phone?.ws.close();
	tv?.ws.close();
	void server?.stop(true);
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

describe('a TV socket holding a guest cookie hears nothing of the guest (#2411)', () => {
	test("its snapshot is the TV's, with no `me`; the phone's names Ana", () => {
		const tvSnap = tv.frames.find((f) => f.t === 'snapshot')!.room!;
		const phoneSnap = phone.frames.find((f) => f.t === 'snapshot')!.room!;
		expect(tvSnap).not.toHaveProperty('me');
		expect(tvSnap).toHaveProperty('screen');
		expect((phoneSnap.me as { singerId: string }).singerId).toBe(ana.id);
		expect(JSON.stringify(tv.frames)).not.toContain(ana.sessionToken);
	});

	test("an event for Ana's phones reaches her phone and not the TV", async () => {
		const tvBefore = tv.frames.length;
		app.outbox.toSinger(ana.id, { t: 'event', e: { kind: 'host.invite-cancelled', id: 'inv-1' } });
		await until(() => phone.frames.some((f) => f.t === 'event'));
		await Bun.sleep(100);
		expect(tv.frames.slice(tvBefore).filter((f) => f.t === 'event')).toEqual([]);
	});

	test('a room broadcast gives the TV only tv.* deltas, never a me.patch', async () => {
		const tvBefore = tv.frames.length;
		app.outbox.roomChanged({ key: 'notice.host', by: { singerId: ana.id }, at: new Date(app.now()).toISOString() });
		// #5717: a frame that carries deltas. An earlier broadcast with nothing for the TV flushes as an empty one, which
		// can still be in flight when `tvBefore` is read.
		await until(() => tv.frames.slice(tvBefore).some((f) => f.t === 'delta' && (f.d as unknown[] | undefined)?.length));
		const d = tv.frames.slice(tvBefore).flatMap((f) => (f.d as { type: string }[] | undefined) ?? []);
		expect(d.length).toBeGreaterThan(0);
		expect(d.every((x) => x.type.startsWith('tv.'))).toBe(true);
	});

	test("Ana's Leave closes her phone, not the TV", async () => {
		app.outbox.releaseSinger(ana.id);
		await until(() => phone.closed);
		await Bun.sleep(100);
		expect(tv.closed).toBe(false);
	});
});
