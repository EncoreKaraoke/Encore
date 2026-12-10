// #5377 (D-18): two `gone` seats whose phones come back must not put the room over its phone cap. A join only ends
// gone seats once it fills the room itself, so the cap is held where a gone seat comes back: its socket. The real
// room channel and the real join, on loopback.
//
// BASE-RED: on origin/main Ben's phone opens as Ben and the room holds 4 phones on a cap of 3.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { LEFT_CLOSE_CODE } from '$lib/contract';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = { dataDir: process.env.DATA_DIR, cap: process.env.ENCORE_MAX_PHONES };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-gone-cap-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { doJoin, roomMembership } = await import('$lib/server/singers/join');

type Seat = { id: string; sessionToken: string };

const app = getApp();
let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
const seats = new Map<string, Seat>();
const clients: WebSocket[] = [];

beforeAll(() => {
	process.env.ENCORE_MAX_PHONES = '3';
	app.rooms.start(app.activeRoomId, app.now());
	room = createRoomChannel(app, createTvChannel(app));
	server = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const seat = seats.get(new URL(req.url).searchParams.get('as') ?? '')!;
			const data: SocketData = {
				role: 'phone',
				singerId: seat.id,
				sessionToken: seat.sessionToken,
				roomId: app.activeRoomId
			};
			return srv.upgrade(req, { data }) ? undefined : new Response('no upgrade', { status: 400 });
		},
		websocket: {
			open(ws: Ws) {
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
});

afterAll(() => {
	for (const ws of clients) ws.close();
	void server?.stop(true);
	for (const [key, was] of [
		['DATA_DIR', envBefore.dataDir],
		['ENCORE_MAX_PHONES', envBefore.cap]
	] as const) {
		if (was === undefined) delete process.env[key];
		else process.env[key] = was;
	}
	rmSync(dataDir, { recursive: true, force: true });
});

/** A phone socket for `who`; resolves with how it ended up: open as itself, or closed with a code. */
async function phone(who: string): Promise<{ ws: WebSocket; closed: () => number | null }> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?as=${who}`);
	clients.push(ws);
	let code: number | null = null;
	ws.onclose = (e) => (code = e.code);
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error(`${who}'s socket did not open`));
	});
	return { ws, closed: () => code };
}

async function until(done: () => boolean, what: string): Promise<void> {
	const deadline = Date.now() + 2_000;
	while (!done()) {
		if (Date.now() > deadline) throw new Error(`never: ${what}`);
		await Bun.sleep(10);
	}
}

const phonesInRoom = () => {
	const { here, away } = roomMembership(app, app.activeRoomId);
	return here.length + away.length;
};

test('two gone seats back after a join: the first takes the free place, the second is sent to join again', async () => {
	// X is here; Ana and Ben are gone (no socket, no presence, no songs).
	for (const name of ['Xi', 'Ana', 'Ben']) {
		const s = app.singers.create(name, 1, app.now(), app.activeRoomId);
		seats.set(name, { id: s.id, sessionToken: s.sessionToken! });
	}
	await phone('Xi');
	await until(() => phonesInRoom() === 1, 'Xi in the room');

	// Cy joins: 2 of 3, so the join ends nobody.
	const cy = doJoin(app, { displayName: 'Cy', slot: 2 }).singer;
	seats.set('Cy', { id: cy.id, sessionToken: cy.sessionToken! });
	expect(phonesInRoom()).toBe(2);

	// Ana's phone comes back: the room's last place.
	const ana = await phone('Ana');
	await until(() => phonesInRoom() === 3, 'Ana back in the room');
	expect(ana.closed()).toBeNull();

	// Ben's phone comes back to a full room: its session ends and its tab is told to join again.
	const ben = await phone('Ben');
	await until(() => ben.closed() !== null, "Ben's socket closed");
	expect(ben.closed()).toBe(LEFT_CLOSE_CODE);
	expect(app.singers.bySessionToken(seats.get('Ben')!.sessionToken)).toBeNull();
	expect(phonesInRoom()).toBe(3);
	// The members are untouched.
	for (const name of ['Xi', 'Ana', 'Cy'])
		expect(app.singers.bySessionToken(seats.get(name)!.sessionToken)?.id).toBe(seats.get(name)!.id);
});
