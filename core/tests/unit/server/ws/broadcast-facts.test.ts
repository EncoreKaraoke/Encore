// #2315: a room broadcast reads what every viewer's snapshot shares (the checks, the recap, the night, the host…) once,
// not once per socket. Counted on the setup checks: a broadcast to five phones reads them as often as one to two.
// The real room channel, served by Bun on a loopback port.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = { data: process.env.DATA_DIR };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-facts-'));
process.env.DATA_DIR = dataDir;

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');

let server: Server<SocketData>;
const clients: WebSocket[] = [];
const singers: { id: string; sessionToken: string }[] = [];
let opened = 0;

beforeAll(() => {
	const app = getApp();
	const room = createRoomChannel(app, createTvChannel(app));
	for (const slot of [1, 2, 3, 4, 5] as const)
		singers.push(app.singers.create(`P${slot}`, slot, app.now(), app.activeRoomId));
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
				room.open(ws);
				room.join(ws);
				room.present(ws);
				opened += 1;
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
	for (const ws of clients) ws.close();
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

/** Opens phones up to `n` and waits until each has its first view (its hello answered). */
async function phones(n: number): Promise<void> {
	while (clients.length < n) {
		const i = clients.length;
		const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?i=${i}`);
		clients.push(ws);
		let heard = false;
		ws.onmessage = () => (heard = true);
		await new Promise<void>((resolve) => (ws.onopen = () => resolve()));
		ws.send(JSON.stringify({ t: 'hello' }));
		for (const until = Date.now() + 5_000; !heard && Date.now() < until;) await Bun.sleep(10);
		expect(heard).toBe(true);
	}
	expect(opened).toBe(n);
}

/** How many times one broadcast reads the room's setup checks. */
function checkReads(): number {
	const app = getApp();
	const list = app.checks.list.bind(app.checks);
	let reads = 0;
	app.checks.list = () => {
		reads += 1;
		return list();
	};
	try {
		app.roomChanged?.();
	} finally {
		app.checks.list = list;
	}
	return reads;
}

test('a broadcast reads the shared room facts once, however many phones it reaches', async () => {
	await phones(2);
	const two = checkReads();
	expect(two).toBeGreaterThan(0);
	await phones(5);
	expect(checkReads()).toBe(two);
});
