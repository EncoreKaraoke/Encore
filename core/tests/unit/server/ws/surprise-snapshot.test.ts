// #1463 over the real room and TV channels: a surprise song reaches its own singer's phone, and every other phone and
// the TV get the stand-in only. surprise.test.ts pins `redactFor` itself; this pins that the snapshot a socket is sent
// goes through it (ws/room-view.ts `viewOf`), which a hand mutation pass found nothing read.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE, type ClientEvent, type QueueEntry } from '$lib/contract';
import { socketSingerId, type SocketData, type Ws } from '$lib/server/ws/socket-data';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-surprise-snap-'));
process.env.DATA_DIR = dataDir;

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');

(await import('../own-app')).ownApp();
const app = getApp();
const maya = app.singers.create('Maya', 1, app.now(), app.activeRoomId);
const ana = app.singers.create('Ana', 2, app.now(), app.activeRoomId);
const people = { maya, ana };
let server: Server<SocketData>;
const sockets: WebSocket[] = [];

const SECRET_TITLE = 'Secret Song Nobody Knows';
const song = {
	id: 'm-surprise-snap',
	source: 'youtube',
	sourceRef: 'x',
	title: SECRET_TITLE,
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/m-surprise-snap-instrumental.flac',
	songProfile: EMPTY_SONG_PROFILE
} as const;

function serve() {
	const tvc = createTvChannel(app);
	const room = createRoomChannel(app, tvc);
	const s = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const url = new URL(req.url);
			const tv = url.searchParams.get('tv');
			const who = people[url.searchParams.get('as') as keyof typeof people];
			const role = tv ? 'tv' : 'phone';
			const data: SocketData = {
				role,
				roomId: app.activeRoomId,
				...(tv
					? { tvId: tv, joinOrigin: url.origin }
					: { singerId: socketSingerId(role, who.id), sessionToken: who.sessionToken })
			};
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
			// As server.ts: a TV's pong is it heard, so the link watch keeps it past `TV_SILENT_MS` (#5736).
			pong(ws: Ws) {
				if (ws.data.role === 'tv') tvc.ponged(ws);
			},
			close(ws: Ws) {
				tvc.close(ws);
				room.close(ws);
			}
		}
	});
	room.bind(s);
	return s;
}

/** The first snapshot this socket is sent, as text. */
async function snapshotOf(query: string): Promise<string> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?${query}`);
	sockets.push(ws);
	const frames: string[] = [];
	ws.onmessage = (m) => void frames.push(String(m.data));
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error(`socket ${query} did not open`));
	});
	ws.send(JSON.stringify({ t: 'hello' }));
	const deadline = Date.now() + 3_000;
	for (;;) {
		const snap = frames.find((f) => (JSON.parse(f) as { t?: string }).t === 'snapshot');
		if (snap) return snap;
		if (Date.now() > deadline) throw new Error(`no snapshot for ${query}`);
		await Bun.sleep(10);
	}
}

beforeAll(() => {
	app.rooms.setTvSeat(app.activeRoomId, null);
	// The row too: without it every write-behind flush fails its foreign key (#5648).
	app.media.upsert(song);
	app.mediaById.set(song.id, song);
	const turn: QueueEntry = {
		id: 'turn-surprise',
		mediaId: song.id,
		singerId: maya.id,
		status: 'queued',
		rotationSeq: 0,
		addedAt: 1,
		surprise: true
	};
	app.state.applyQueueOp({ op: 'line.add', entry: turn }, { heldId: null });
	server = serve();
});

afterAll(() => {
	for (const ws of sockets) ws.close();
	void server?.stop(true);
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

test("a surprise song is named on its singer's phone only: another phone and the TV get the stand-in", async () => {
	expect(await snapshotOf('as=maya')).toContain(SECRET_TITLE);
	for (const query of ['as=ana', 'tv=tvMain']) {
		const snap = await snapshotOf(query);
		expect(snap, query).not.toContain(SECRET_TITLE);
		expect(snap, query).not.toContain(song.id);
	}
});
