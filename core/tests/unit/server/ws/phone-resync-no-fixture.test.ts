// D-32's gate on a phone's resync: a fixture build sends a phone that resyncs the door's loaded room
// (two-phones-tv.test.ts). Without ENCORE_FIXTURES the door refuses, nothing is published, and a phone's resync is
// sent the real room, as it always was.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import type { RequestEvent } from '@sveltejs/kit';
import type { ClientEvent } from '$lib/contract';
import type { RoomSnapshot } from '$lib/contract/state';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

// A temp DATA_DIR, never the checkout's ./data, and the fixture flag off, as a release build runs.
const envBefore = { data: process.env.DATA_DIR, fixtures: process.env.ENCORE_FIXTURES };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-resync-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();
delete process.env.ENCORE_FIXTURES;

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { createPhoneChannel } = await import('$lib/server/ws/phone');
const { handleFixture } = await import('$lib/server/dev/fixture-route');

type Frame = { t?: string; epoch?: string; rev?: number; room?: RoomSnapshot } & Record<string, unknown>;

let server: Server<SocketData>;
let ws: WebSocket;
const frames: Frame[] = [];
/** Every room the door handed the room channel to publish. */
const published: unknown[] = [];

/** The socket handlers in server.ts's order, over the real channels, with one joined phone. */
function serve() {
	const app = getApp();
	const tv = createTvChannel(app);
	const room = createRoomChannel(app, tv);
	const phone = createPhoneChannel(app, room);
	const publish = app.publishFixture;
	app.publishFixture = (f) => {
		published.push(f);
		publish?.(f);
	};
	const ana = app.singers.create('Ana', 1, app.now(), app.activeRoomId);
	const s = Bun.serve<SocketData>({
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
				tv.open(ws);
				room.present(ws);
			},
			message(ws: Ws, raw) {
				const decoded: unknown = JSON.parse(String(raw));
				const deps = room.depsFor(ws);
				tv.heard(ws);
				if (room.envelope(ws, decoded, deps) || decoded === null || typeof decoded !== 'object') return;
				const evt = decoded as ClientEvent;
				if (!tv.message(ws, evt, deps)) phone.message(ws, evt, deps);
			},
			close(ws: Ws) {
				tv.close(ws);
				room.close(ws);
			}
		}
	});
	room.bind(s);
	return s;
}

/** The first snapshot this phone heard past `from`. */
async function snapshotAfter(from: number): Promise<Frame> {
	const deadline = Date.now() + 5_000;
	for (;;) {
		const f = frames.slice(from).find((x) => x.t === 'snapshot');
		if (f) return f;
		if (Date.now() > deadline) throw new Error('no snapshot');
		await Bun.sleep(10);
	}
}

async function resync(): Promise<Frame> {
	const from = frames.length;
	ws.send(JSON.stringify({ t: 'resync' }));
	return snapshotAfter(from);
}

beforeAll(async () => {
	server = serve();
	ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?role=phone`);
	ws.onmessage = (m) => frames.push(JSON.parse(String(m.data)) as Frame);
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error('socket did not open'));
	});
	ws.send(JSON.stringify({ t: 'hello' }));
});

afterAll(() => {
	ws?.close();
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	if (envBefore.fixtures === undefined) delete process.env.ENCORE_FIXTURES;
	else process.env.ENCORE_FIXTURES = envBefore.fixtures;
	rmSync(dataDir, { recursive: true, force: true });
});

describe('a phone that resyncs without ENCORE_FIXTURES', () => {
	test('is sent the real room, before and after a load is asked of the door, which refuses it', async () => {
		const hello = await snapshotAfter(0);
		const before = await resync();
		expect(before.epoch).toBe(hello.epoch);
		expect(before.room?.turns, 'a phone hears a RoomSnapshot').toBeArray();

		const url = new URL('http://127.0.0.1/api/dev/fixture');
		const request = new Request(url, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ at: 'theo' })
		});
		const event = {
			url,
			request,
			getClientAddress: () => '127.0.0.1',
			platform: { server }
		} as unknown as RequestEvent;
		expect((await handleFixture(event))?.status, 'the door is shut').toBe(404);
		expect(published).toEqual([]);

		const after = await resync();
		expect(after.epoch).toBe(hello.epoch);
		// What a fixture load replaces. The room's own timers (D-13 checks, the night's phase) may move `room` and `rev`
		// meanwhile, so neither is compared.
		const party = ({ people, turns, now, songs, cheers, recap }: RoomSnapshot) => ({
			people,
			turns,
			now,
			songs,
			cheers,
			recap
		});
		expect(party(after.room!)).toEqual(party(before.room!));
	});
});
