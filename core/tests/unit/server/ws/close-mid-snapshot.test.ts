// #5429 (the #5752 review): End the night's timer closes the night with a phone connected. The close's own
// `roomChanged` builds a snapshot before its last step closes the open night, and that snapshot names the next night.
// The night the close ended keeps who ended it (a cold /ended, S-07), and the next starts with none of its state.
// The real room channel, on loopback.
import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { eq } from 'drizzle-orm';
import { nights } from '$lib/server/db/schema';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

const envBefore = { data: process.env.DATA_DIR };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-close-mid-snapshot-'));
process.env.DATA_DIR = dataDir;
const { ownApp, bootPassesDone } = await import('../own-app');
ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { endNight, resumeNightEnd } = await import('$lib/server/nights/night-end');

let server: Server<SocketData>;
let app: ReturnType<typeof getApp>;
let ana: { id: string; sessionToken: string };
let phone: { ws: WebSocket; frames: { t?: string }[] };

async function until<T>(read: () => T | undefined, ms = 2_000): Promise<T | undefined> {
	const deadline = Date.now() + ms;
	for (;;) {
		const got = read();
		if (got !== undefined || Date.now() > deadline) return got;
		await Bun.sleep(20);
	}
}

beforeAll(async () => {
	app = getApp();
	const room = createRoomChannel(app, createTvChannel(app));
	ana = app.singers.create('Ana', 1, app.now(), app.activeRoomId);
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
	await bootPassesDone(app);
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?role=phone`);
	phone = { ws, frames: [] };
	ws.onmessage = (m) => void phone.frames.push(JSON.parse(String(m.data)) as { t?: string });
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error('the phone did not open'));
	});
	ws.send(JSON.stringify({ t: 'hello' }));
	await until(() => phone.frames.find((f) => f.t === 'snapshot'));
});

afterAll(() => {
	phone?.ws.close();
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

test("the timer's close, a phone connected: the night it closed keeps who ended it, and the next is fresh", () => {
	const roomId = app.activeRoomId;
	app.rooms.start(roomId, app.now());
	const ended = app.nights.nightOf(roomId, app.now());
	const timers: (() => void)[] = [];
	app.state.atomically(() => endNight(app, { singerId: ana.id }, 'now', (_ms, run) => void timers.push(run)));
	const later = spyOn(app, 'now').mockReturnValue(Date.now() + 61_000);
	try {
		for (const run of timers) run();
	} finally {
		later.mockRestore();
	}
	expect(app.nights.lastClosed(roomId, 0)).toMatchObject({ id: ended, by: { singerId: ana.id } });
	const rows = app.db.select().from(nights).where(eq(nights.roomId, roomId)).all();
	const closed = rows.find((n) => n.id === ended)!;
	expect([closed.status, closed.endedBySingerId, closed.endingAt]).toEqual(['closed', ana.id, null]);
	// One night not closed, the next: begun by nothing yet, with none of the closed night's state.
	const open = rows.filter((n) => n.status !== 'closed');
	expect(open.map((n) => [n.endedAt, n.partyStartedAt, n.endedBySingerId, n.endingAt])).toEqual([
		[null, null, null, null]
	]);
	expect([app.rooms.startedAt(roomId), app.rooms.endedAt(roomId), app.rooms.endedBy(roomId)]).toEqual([
		null,
		null,
		null
	]);
	// No stray row: the night closed, and the next one.
	expect(rows.length).toBe(2);
});

test('a close cut off before the code rotates, a phone connected: the night is still ending, and boot closes it', () => {
	const roomId = app.activeRoomId;
	app.rooms.start(roomId, app.now());
	const code = app.rooms.byId(roomId)!.code;
	const timers: (() => void)[] = [];
	app.state.atomically(() => endNight(app, { singerId: ana.id }, 'now', (_ms, run) => void timers.push(run)));
	const endedAt = app.rooms.endedAt(roomId);
	const later = spyOn(app, 'now').mockReturnValue(Date.now() + 61_000);
	// A snapshot mid-close (any room broadcast, to the connected phone), then a crash at the rotation.
	const crash = spyOn(app.rooms, 'rotateCode').mockImplementation(() => {
		app.outbox.roomChanged();
		throw new Error('crash');
	});
	const quiet = spyOn(console, 'error').mockImplementation(() => {});
	try {
		for (const run of timers)
			try {
				run();
			} catch {
				// the crash
			}
		expect(crash).toHaveBeenCalledTimes(1);
		expect(endedAt).not.toBeNull();
		expect([app.rooms.endedAt(roomId), app.rooms.byId(roomId)!.code]).toEqual([endedAt, code]);
		// Boot: memory is gone, the row is not, and the close runs again to its end.
		crash.mockRestore();
		delete (app as unknown as Record<symbol, unknown>)[Symbol.for('encore.nightEnd')];
		resumeNightEnd(app, () => {});
	} finally {
		crash.mockRestore();
		quiet.mockRestore();
		later.mockRestore();
	}
	expect(app.rooms.endedAt(roomId)).toBeNull();
	expect(app.rooms.byId(roomId)!.code).not.toBe(code);
	expect(app.nights.lastClosed(roomId, endedAt!)?.by).toEqual({ singerId: ana.id });
});
