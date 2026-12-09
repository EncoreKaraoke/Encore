// #2115 (T-06, D-11): on the real room and TV channels over a loopback Bun server, a song that fails on stage sends the
// room's TV a `fail.tv` notice naming its singer, held for the band's 5 s, while the next song is held for it.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE, type ClientEvent, type Media, type TvNotice } from '$lib/contract';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-2115-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { createPhoneChannel } = await import('$lib/server/ws/phone');
const { handlePlayerCommand, handleTelemetry } = await import('$lib/server/realtime/player');
const { TV_TIMINGS } = await import('$lib/server/tv/tv-snapshot');

type Frame = { t?: string; d?: { type: string; notices?: TvNotice[] }[] };

const app = getApp();
// Past H-03's Start the party: the hold before it is always on (CLN-001).
app.rooms.start(app.activeRoomId, app.now());
let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
let phoneSide: Ws | undefined;
const ana = app.singers.create('Ana', 1, app.now(), app.activeRoomId);
const sockets: WebSocket[] = [];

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

function serve() {
	const tv = createTvChannel(app);
	room = createRoomChannel(app, tv);
	const phone = createPhoneChannel(app, room);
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

beforeAll(() => void (server = serve()));
afterAll(() => {
	for (const ws of sockets) ws.close();
	void server?.stop(true);
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

test("a song that fails on stage sends the TV fail.tv, naming its singer, for the band's 5 s", async () => {
	await connect('as=ana');
	const tv = await connect('role=tv');
	await Bun.sleep(100);
	const deps = room.depsFor(phoneSide!);
	// The app is the process's one: the room goes back as it was, so a later file's room starts clean.
	const before = { entries: [...deps.state.entries], playback: { ...deps.state.playback } };
	const ids = ['fail-m1', 'fail-m2'];
	try {
		for (const id of ids) deps.mediaById.set(id, media(id));
		deps.state.hydrate(
			ids.map((mediaId, i) => ({
				id: `fail-t${i + 1}`,
				mediaId,
				singerId: ana.id,
				status: 'queued' as const,
				rotationSeq: i,
				addedAt: i + 1
			})),
			null
		);
		handlePlayerCommand({ cmd: 'play' }, deps);
		const failedAt = Date.now();
		handleTelemetry({ entryId: deps.state.playback.currentEntryId!, positionSec: 0, failed: true }, deps);
		const deadline = Date.now() + 5_000;
		let band: TvNotice | undefined;
		while (!band && Date.now() < deadline) {
			band = tv
				.flatMap((f) => (f.t === 'delta' ? (f.d ?? []) : []))
				.flatMap((d) => (d.type === 'tv.notice' ? (d.notices ?? []) : []))
				.find((n) => n.key === 'fail.tv');
			await Bun.sleep(10);
		}
		expect(band?.by).toMatchObject({ singerId: ana.id });
		const life = Date.parse(band!.expiresAt) - Date.parse(band!.at);
		expect(life).toBe(TV_TIMINGS.bandMs);
		expect(Date.parse(band!.at) - failedAt).toBeLessThan(1_000);
	} finally {
		for (const id of ids) deps.mediaById.delete(id);
		deps.state.hydrate(before.entries, before.playback);
	}
});
