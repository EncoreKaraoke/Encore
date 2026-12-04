// #2404's guard: when a song fails, the server publishes the line change, the held (paused) playback and the new now
// playing in one synchronous burst, and the old TV must hear them in ONE frame, in that order. Split, the TV drops the
// pause while it is still behind and starts the next song under the notice (wont-play.spec.ts). The real room and TV
// channels, served by Bun on a loopback port.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry, type ServerEvent } from '$lib/contract';
import type { HubDeps } from '$lib/server/realtime/hub';
import { AuthoritativeState } from '$lib/server/state/store';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = { data: process.env.DATA_DIR };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-burst-'));
process.env.DATA_DIR = dataDir;

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { handlePlayerCommand, handleTelemetry } = await import('$lib/server/realtime/player');

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

type Frame = { t?: string; legacy?: ServerEvent[] };

let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
let tvSide: Ws | undefined;
let tv: WebSocket;
const frames: Frame[] = [];

beforeAll(async () => {
	const app = getApp();
	// D-39: a song starts only once the party has.
	app.rooms.start(app.activeRoomId, app.now());
	const tvChannel = createTvChannel(app);
	room = createRoomChannel(app, tvChannel);
	server = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const data: SocketData = { role: 'tv', roomId: app.activeRoomId, joinOrigin: new URL(req.url).origin };
			return srv.upgrade(req, { data }) ? undefined : new Response('no upgrade', { status: 400 });
		},
		websocket: {
			open(ws: Ws) {
				room.open(ws);
				if (tvChannel.refuseAtOpen(ws)) return;
				room.join(ws);
				tvChannel.open(ws);
				room.present(ws);
				tvSide = ws;
			},
			message(ws: Ws, raw) {
				const decoded: unknown = JSON.parse(String(raw));
				const deps = room.depsFor(ws);
				tvChannel.heard(ws);
				room.envelope(ws, decoded, deps);
			},
			close(ws: Ws) {
				tvChannel.close(ws);
				room.close(ws);
			}
		}
	});
	room.bind(server);
	tv = new WebSocket(`ws://127.0.0.1:${server.port}/ws?role=tv`);
	tv.onmessage = (m) => frames.push(JSON.parse(String(m.data)) as Frame);
	await new Promise<void>((resolve, reject) => {
		tv.onopen = () => resolve();
		tv.onerror = () => reject(new Error('the TV socket did not open'));
	});
	tv.send(JSON.stringify({ t: 'hello' }));
});

afterAll(() => {
	tv?.close();
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

const BURST: ServerEvent['type'][] = ['queue:patch', 'playback:state', 'nowplaying:changed'];
const inBurst = (f: Frame) => (f.legacy ?? []).filter((e) => BURST.includes(e.type));

test('a failed song’s line change, held playback and now playing reach the TV in one frame, in that order', async () => {
	// Theo's song on stage, Ana's behind it; the burst goes out through the room channel's own publish.
	const state = new AuthoritativeState();
	state.hydrate(
		['theo', 'ana'].map((id, i): QueueEntry => ({
			id,
			mediaId: `m-${id}`,
			singerId: id,
			status: 'queued',
			rotationSeq: i,
			addedAt: i + 1
		})),
		null
	);
	const mediaById = new Map(['m-theo', 'm-ana'].map((id) => [id, media(id)]));
	const deps: HubDeps = { ...room.depsFor(tvSide!), state, mediaById, actorSingerId: 'theo' };
	handlePlayerCommand({ cmd: 'play' }, deps);
	const failed = state.playback.currentEntryId;
	expect(failed).toBe('theo');
	await Bun.sleep(400); // past the coalescing window the start opened
	const from = frames.length;
	handleTelemetry({ entryId: failed!, positionSec: 0, failed: true }, deps);
	const deadline = Date.now() + 2_000;
	while (!frames.slice(from).some((f) => inBurst(f).some((e) => e.type === 'nowplaying:changed'))) {
		if (Date.now() > deadline) throw new Error('the TV never heard the new now playing');
		await Bun.sleep(10);
	}
	const carrying = frames.slice(from).filter((f) => inBurst(f).length > 0);
	expect(carrying).toHaveLength(1);
	const events = inBurst(carrying[0]);
	expect(events.map((e) => e.type)).toEqual(BURST);
	const playback = events[1] as Extract<ServerEvent, { type: 'playback:state' }>;
	const now = events[2] as Extract<ServerEvent, { type: 'nowplaying:changed' }>;
	expect(now.current?.id).toBe('ana');
	// The held song: on stage but paused for the notice, named in the same frame as the move to it.
	expect(playback.state).toMatchObject({ currentEntryId: now.current?.id, isPlaying: false });
});
