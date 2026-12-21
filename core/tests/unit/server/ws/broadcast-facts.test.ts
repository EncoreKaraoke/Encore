// #2315: a room broadcast reads what every viewer's snapshot shares (the checks, the recap, the night, the host…) once,
// not once per socket. Counted on the setup checks: a broadcast to five phones reads them as often as one to two.
// The real room channel, served by Bun on a loopback port.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import type { Delta } from '$lib/contract/state';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = { data: process.env.DATA_DIR };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-facts-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');

let server: Server<SocketData>;
const clients: WebSocket[] = [];
const singers: { id: string; sessionToken: string }[] = [];
let opened = 0;
/** Every delta each phone has heard, by phone. */
const deltas: Delta[][] = [];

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
		deltas.push([]);
		ws.onmessage = (m) => {
			heard = true;
			const frame = JSON.parse(String(m.data)) as { d?: Delta[] };
			deltas[i].push(...(frame.d ?? []));
		};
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
		app.outbox.roomChanged();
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

	// Shared facts, personal views: P1 hosts and invites P2. In one broadcast only the host's view carries the invite,
	// and only the invitee's `me` carries its side (D-40).
	const app = getApp();
	app.rooms.handHost(app.activeRoomId, singers[0].id, app.now());
	app.rooms.invites.invite(app.activeRoomId, singers[0].id, singers[0].id, singers[1].id, app.now());
	for (const d of deltas) d.length = 0;
	app.outbox.roomChanged();
	/** The last `patch` of that type a phone heard with `key` in it. */
	const last = (i: number, type: 'room.patch' | 'me.patch', key: string) =>
		(
			deltas[i].findLast((x) => x.type === type && 'patch' in x && key in (x.patch as object)) as
				{ patch: Record<string, unknown> } | undefined
		)?.patch;
	const hostOf = (i: number) => last(i, 'room.patch', 'host') as { host?: { invite?: unknown } } | undefined;
	for (const until = Date.now() + 5_000; !(hostOf(0) && hostOf(1)) && Date.now() < until;) await Bun.sleep(10);
	expect(hostOf(0)?.host?.invite).toMatchObject({ to: { singerId: singers[1].id } });
	expect(hostOf(1)?.host).toBeTruthy();
	expect(hostOf(1)?.host?.invite).toBeUndefined();
	expect(last(1, 'me.patch', 'hostInvite')?.hostInvite).toMatchObject({ from: { singerId: singers[0].id } });
	expect(last(0, 'me.patch', 'hostInvite')).toBeUndefined();
});
