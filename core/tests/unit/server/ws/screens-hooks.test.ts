// #5985: the host's Screens page controls (ws/tv-screens-control.ts) are built inside `createTvChannel`, before the
// room channel sets the TV channel's hooks (`onStatus`, `onShutOut`). Each control must call the hook set at that
// moment, not the no-op it was built with: here the hooks are set after both channels are built, and rename, remove
// and resync must reach them.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import type { ClientEvent } from '$lib/contract';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-5985-'));
process.env.DATA_DIR = dataDir;

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');

(await import('../own-app')).ownApp();
const app = getApp();
let server: Server<SocketData>;
let statusCalls = 0;
const shutOutTo: (string | undefined)[] = [];
const sockets: WebSocket[] = [];

function serve() {
	const tvc = createTvChannel(app, { shutOutAfterMs: 50 });
	const room = createRoomChannel(app, tvc);
	const s = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const tv = new URL(req.url).searchParams.get('tv')!;
			const data: SocketData = { role: 'tv', roomId: app.activeRoomId, tvId: tv, joinOrigin: new URL(req.url).origin };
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
			pong: (ws: Ws) => tvc.ponged(ws),
			close(ws: Ws) {
				tvc.close(ws);
				room.close(ws);
			}
		}
	});
	room.bind(s);
	// Set after both channels are built and bound (the room channel sets its own in `bind`): the controls already
	// exist by now, and these replace the room's.
	tvc.onStatus(() => void statusCalls++);
	tvc.onShutOut((ws) => void shutOutTo.push(ws.data.tvId));
	return s;
}

async function until(ok: () => boolean, ms = 3_000): Promise<void> {
	const deadline = Date.now() + ms;
	while (!ok()) {
		if (Date.now() > deadline) throw new Error('timed out');
		await Bun.sleep(10);
	}
}

async function connectTv(id: string): Promise<void> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?tv=${id}`);
	sockets.push(ws);
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error(`tv ${id} did not open`));
	});
	await until(() => app.screens!.screens().some((s) => s.id === id && s.status === 'ok'));
}

beforeAll(async () => {
	// The app is one per process, so an earlier file's TV can still hold the stored seat: start with it free.
	app.rooms.setTvSeat(app.activeRoomId, null);
	server = serve();
	await connectTv('tvMain');
	await connectTv('tvCopy');
});

afterAll(() => {
	for (const ws of sockets) ws.close();
	void server?.stop(true);
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

describe('the Screens page controls call the hooks set after the TV channel is built (#5985)', () => {
	test('a rename reaches the status hook', () => {
		const before = statusCalls;
		expect(app.screens!.rename('tvCopy', 'Kitchen')).toBe(true);
		expect(statusCalls).toBeGreaterThan(before);
	});

	test('a resync tells the screen through the shut-out hook', () => {
		shutOutTo.length = 0;
		expect(app.screens!.resync('tvCopy')).toBe('ok');
		expect(shutOutTo).toEqual(['tvCopy']);
	});

	test('a remove reaches the status hook at once, and the shut-out hook for its socket once the window passes', async () => {
		const before = statusCalls;
		shutOutTo.length = 0;
		expect(app.screens!.remove('tvCopy')).toBe('ok');
		expect(statusCalls).toBeGreaterThan(before);
		await until(() => shutOutTo.length > 0);
		expect(shutOutTo).toEqual(['tvCopy']);
	});
});
