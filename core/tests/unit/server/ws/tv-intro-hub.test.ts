// #2112 (T-03, D-21, D-37): on the real room and TV channels over a loopback Bun server, a song in its intro sends the
// room's TV the `intro` scene with the hub's own countdown end, so T-03 shows in a live room.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE, type ClientEvent, type Media } from '$lib/contract';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-2112-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { handlePlayerCommand } = await import('$lib/server/realtime/player');

type Frame = { t?: string; d?: { type: string; scene?: string; payload?: Record<string, unknown> }[] };

const app = getApp();
// Past H-03's Start the party: the hold before it is always on (CLN-001).
app.rooms.start(app.activeRoomId, app.now());
let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
let phoneSide: Ws | undefined;
const ana = app.singers.create('Ana', 1, app.now(), app.activeRoomId);
const sockets: WebSocket[] = [];

const media: Media = {
	id: 'intro-m1',
	source: 'youtube',
	sourceRef: 'x',
	title: 'intro-m1',
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/intro-m1-instrumental.flac',
	songProfile: EMPTY_SONG_PROFILE
};

function serve() {
	const tv = createTvChannel(app);
	room = createRoomChannel(app, tv);
	const s = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const role = new URL(req.url).searchParams.get('role') ?? 'phone';
			const data: SocketData = {
				role,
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
				if (ws.data.role !== 'tv') phoneSide = ws;
			},
			message(ws: Ws, raw) {
				const decoded: unknown = JSON.parse(String(raw));
				const deps = room.depsFor(ws);
				tv.heard(ws);
				if (room.envelope(ws, decoded, deps) || decoded === null || typeof decoded !== 'object') return;
				tv.message(ws, decoded as ClientEvent, deps);
			},
			// As server.ts: a pong keeps the TV's link up past `TV_SILENT_MS` (#5736).
			pong: (ws: Ws) => tv.ponged(ws),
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

beforeAll(() => void (server = serve()));
afterAll(() => {
	for (const ws of sockets) ws.close();
	void server?.stop(true);
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

test("a song in its intro sends the TV the intro scene, ending when the hub's countdown does", async () => {
	await connect('as=ana');
	const tv = await connect('role=tv');
	await Bun.sleep(100);
	const deps = room.depsFor(phoneSide!);
	// The app is the process's one: the room goes back as it was, so a later file's room starts clean.
	const before = { entries: [...deps.state.entries], playback: { ...deps.state.playback } };
	try {
		deps.mediaById.set(media.id, media);
		app.media.upsert(media);
		deps.state.hydrate(
			[{ id: 'intro-t1', mediaId: media.id, singerId: ana.id, status: 'queued', rotationSeq: 0, addedAt: 1 }],
			null
		);
		// This test's TV holds no paired seat; with none the song would hold at its start (#5513) and send its own scene.
		handlePlayerCommand({ cmd: 'play' }, { ...deps, tvConnected: () => true });
		const introUntil = app.now() + 5_000;
		deps.state.setPlayback({ isPlaying: false, introUntil });
		deps.publish({ type: 'playback:state', state: deps.state.playback, rev: deps.state.rev });
		const deadline = Date.now() + 5_000;
		let intro: { scene?: string; payload?: Record<string, unknown> } | undefined;
		while (!intro && Date.now() < deadline) {
			intro = tv
				.flatMap((f) => (f.t === 'delta' ? (f.d ?? []) : []))
				.find((d) => d.type === 'tv.scene' && d.scene === 'intro');
			await Bun.sleep(10);
		}
		expect(intro?.payload).toEqual({ scene: 'intro', introEndsAt: new Date(introUntil).toISOString() });
	} finally {
		deps.mediaById.delete(media.id);
		deps.state.hydrate(before.entries, before.playback);
	}
});
