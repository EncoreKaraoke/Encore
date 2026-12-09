// #2118 (T-08, D-13, D-21): on the real room and TV channels over a loopback Bun server, a test tone sends the room's
// TV `tv:chime` and the `test` scene, which ends on the answer, or on its own when the window runs out.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import type { ClientEvent } from '$lib/contract';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-2118-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { createPhoneChannel } = await import('$lib/server/ws/phone');
const { SOUND_TEST_MS } = await import('$lib/server/checks/service');

type Frame = { t?: string; type?: string; d?: { type: string; scene?: string }[] };

const app = getApp();
let server: Server<SocketData>;
const sockets: WebSocket[] = [];

function serve() {
	// The seat's holder is kept in the room's row: start free, so this file's screen is the room's TV even after
	// another file's screens held it in the same process.
	app.rooms.setTvSeat(app.activeRoomId, null);
	// And an empty stage: the test sound is refused over a song (D-13), and the stage outranks the test scene.
	app.state.hydrate([], null);
	app.state.setPlayback({ currentEntryId: null, isPlaying: false });
	const tv = createTvChannel(app);
	const room = createRoomChannel(app, tv);
	const phone = createPhoneChannel(app, room);
	const ana = app.singers.create('Ana', 1, app.now(), app.activeRoomId);
	const s = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const q = new URL(req.url).searchParams;
			const role = q.get('role') ?? 'phone';
			const data: SocketData = {
				role,
				tvId: q.get('tv') ?? undefined,
				singerId: role === 'tv' ? undefined : ana.id,
				sessionToken: role === 'tv' ? undefined : ana.sessionToken,
				roomId: app.activeRoomId,
				...(role === 'tv' && { joinOrigin: 'http://127.0.0.1' })
			};
			return srv.upgrade(req, { data }) ? undefined : new Response('no upgrade', { status: 400 });
		},
		websocket: {
			open(ws: Ws) {
				room.open(ws);
				if (tv.refuseAtOpen(ws)) return;
				room.join(ws);
				tv.open(ws);
				room.present(ws);
			},
			message(ws: Ws, raw) {
				const decoded: unknown = JSON.parse(String(raw));
				const deps = room.depsFor(ws);
				tv.heard(ws);
				if (room.envelope(ws, decoded, deps) || decoded === null || typeof decoded !== 'object') return;
				if (!tv.message(ws, decoded as ClientEvent, deps)) phone.message(ws, decoded as ClientEvent, deps);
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

async function connect(query: string): Promise<Frame[]> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?${query}`);
	const frames: Frame[] = [];
	ws.onmessage = (m) => frames.push(JSON.parse(String(m.data)) as Frame);
	await new Promise<void>((resolve) => (ws.onopen = () => resolve()));
	ws.send(JSON.stringify({ t: 'hello' }));
	sockets.push(ws);
	return frames;
}

/** The TV's scenes from its deltas, in order. */
const scenes = (frames: Frame[]) =>
	frames
		.flatMap((f) => (f.t === 'delta' ? (f.d ?? []) : []))
		.filter((d) => d.type === 'tv.scene')
		.map((d) => d.scene);

async function until(ok: () => boolean): Promise<void> {
	const deadline = Date.now() + 5_000;
	while (!ok() && Date.now() < deadline) await Bun.sleep(10);
}

beforeAll(() => void (server = serve()));
afterAll(() => {
	for (const ws of sockets) ws.close();
	void server?.stop(true);
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

test('a test tone: tv:chime, then the test scene until the answer; a second test whose window runs out ends alone', async () => {
	await connect('as=ana');
	const tv = await connect('role=tv&tv=tv2118');
	await Bun.sleep(100);

	// What POST /api/room/checks/sound/test does.
	expect(app.screens!.chime()).toBe('ok');
	app.checks.soundAsked(app.now());
	app.roomChanged!();
	await until(() => scenes(tv).at(-1) === 'test');
	expect(tv.some((f) => f.type === 'tv:chime')).toBe(true);
	expect(scenes(tv).at(-1)).toBe('test');

	// The answer on the phone ends it.
	app.checks.soundHeard(true);
	app.roomChanged!();
	await until(() => scenes(tv).at(-1) !== 'test');
	expect(scenes(tv).at(-1)).not.toBe('test');

	// Asked again, its window nearly gone: the TV leaves T-08 on its own once it runs out.
	const shown = scenes(tv).length;
	app.checks.soundAsked(app.now() - SOUND_TEST_MS + 300);
	app.roomChanged!();
	await until(() => scenes(tv).slice(shown).includes('test'));
	await until(() => scenes(tv).at(-1) !== 'test');
	expect(scenes(tv).slice(shown)).toContain('test');
	expect(scenes(tv).at(-1)).not.toBe('test');
	expect(app.checks.testEndsAt()).toBeLessThan(app.now());
});
