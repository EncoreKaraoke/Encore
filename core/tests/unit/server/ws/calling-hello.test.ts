// #5161 (DL-BLD-315): T-03 reads "Calling" while the singer on stage has no Start to tap. That moves with the phones,
// not only the room's state: the singer's phone saying hello with Start on screen answers the call, and the TV hears
// `now.calling` go at once, with no other change. The real TV and room channels, over a loopback Bun server.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE, type ClientEvent, type Media } from '$lib/contract';
import type { Delta, TvSnapshot } from '$lib/contract/state';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-calling-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { handlePlayerCommand } = await import('$lib/server/realtime/player');

type Frame = { t?: string; room?: TvSnapshot; d?: Delta[] };
interface Client {
	ws: WebSocket;
	frames: Frame[];
}

const app = getApp();
let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
let anySide: Ws | undefined;
const singers = {} as Record<'ana' | 'bo', { id: string; sessionToken: string }>;
const clients: WebSocket[] = [];

const media: Media = {
	id: 'calling-m1',
	source: 'youtube',
	sourceRef: 'x',
	title: 'm1',
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/calling-m1-instrumental.flac',
	songProfile: EMPTY_SONG_PROFILE
};

beforeAll(() => {
	app.rooms.start(app.activeRoomId, app.now()); // past H-03's Start the party (CLN-001)
	const tv = createTvChannel(app);
	room = createRoomChannel(app, tv);
	singers.ana = app.singers.create('Ana', 1, app.now(), app.activeRoomId);
	singers.bo = app.singers.create('Bo', 2, app.now(), app.activeRoomId);
	server = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const url = new URL(req.url);
			const who = url.searchParams.get('as') as 'ana' | 'bo' | 'tv';
			const data: SocketData =
				who === 'tv'
					? { role: 'tv', roomId: app.activeRoomId, tvId: 'calling-tv', joinOrigin: url.origin }
					: {
							role: 'phone',
							singerId: singers[who].id,
							sessionToken: singers[who].sessionToken,
							roomId: app.activeRoomId
						};
			return srv.upgrade(req, { data }) ? undefined : new Response('no upgrade', { status: 400 });
		},
		websocket: {
			open(ws: Ws) {
				room.open(ws);
				if (ws.data.role === 'tv' && tv.refuseAtOpen(ws)) return;
				room.join(ws);
				if (ws.data.role === 'tv') tv.open(ws);
				room.present(ws);
				anySide = ws;
			},
			message(ws: Ws, raw) {
				const decoded: unknown = JSON.parse(String(raw));
				const deps = room.depsFor(ws);
				if (ws.data.role === 'tv') tv.heard(ws);
				if (room.envelope(ws, decoded, deps) || decoded === null || typeof decoded !== 'object') return;
				if (ws.data.role === 'tv') tv.message(ws, decoded as ClientEvent, deps);
			},
			// As server.ts: a TV's pong is it heard, so it is not dropped as silent (`TV_SILENT_MS`).
			pong(ws: Ws) {
				if (ws.data.role === 'tv') tv.ponged(ws);
			},
			close(ws: Ws) {
				if (ws.data.role === 'tv') tv.close(ws);
				room.close(ws);
			}
		}
	});
	room.bind(server);
});

afterAll(() => {
	if (anySide) {
		const { state, mediaById } = room.depsFor(anySide);
		mediaById.delete(media.id);
		state.hydrate([], null);
		state.setPlayback({ currentEntryId: null, isPlaying: false });
	}
	for (const ws of clients) ws.close();
	void server?.stop(true);
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

async function until(ok: () => boolean, what: string, ms = 2_000): Promise<void> {
	const deadline = Date.now() + ms;
	while (!ok()) {
		if (Date.now() > deadline) throw new Error(`never: ${what}`);
		await Bun.sleep(10);
	}
}

/** A socket for `who`, said hello on (`start`: its screen shows Start, or T-03 for the TV). */
async function connect(who: 'ana' | 'bo' | 'tv', start: boolean): Promise<Client> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?as=${who}`);
	clients.push(ws);
	const client: Client = { ws, frames: [] };
	ws.onmessage = (m) => client.frames.push(JSON.parse(String(m.data)) as Frame);
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error(`${who}'s socket did not open`));
	});
	ws.send(JSON.stringify({ t: 'hello', start }));
	await until(() => client.frames.some((f) => f.t === 'snapshot'), `${who}'s snapshot`);
	return client;
}

/** The TV's `now` as its frames have it so far: the snapshot, then each `tv.now` delta. */
function tvNow(c: Client): TvSnapshot['now'] {
	let now: TvSnapshot['now'] = null;
	for (const f of c.frames) {
		if (f.t === 'snapshot' && f.room) now = f.room.now;
		for (const d of f.d ?? []) if (d.type === 'tv.now') now = d.now;
	}
	return now;
}

test("the singer's phone showing Start answers the call on the TV at once; its close calls again", async () => {
	const tv = await connect('tv', true);
	const ana = await connect('ana', false);
	const deps = room.depsFor(anySide!);
	deps.mediaById.set(media.id, media);
	app.media.upsert(media);
	const entry = (id: string, singerId: string, i: number) => ({
		id,
		mediaId: media.id,
		singerId,
		status: 'queued' as const,
		rotationSeq: i,
		addedAt: i + 1
	});
	deps.state.hydrate([entry('calling-t1', singers.ana.id, 0), entry('calling-t2', singers.bo.id, 1)], null);
	handlePlayerCommand({ cmd: 'play' }, deps);
	deps.publish({ type: 'playback:state', state: deps.state.playback, rev: deps.state.rev });
	await until(() => tvNow(tv)?.calling === true, 'the TV hears the call');
	expect(tvNow(tv)).toMatchObject({ turnId: 'calling-t1', state: 'intro' });

	// Ana's phone comes up on Start: same socket, a new hello.
	ana.ws.send(JSON.stringify({ t: 'hello', start: true }));
	await until(() => tvNow(tv)?.calling === undefined, 'the TV hears the call answered');
	expect(tvNow(tv)).toMatchObject({ turnId: 'calling-t1', state: 'intro' });

	// Her phone goes (a close): nothing shows Start again, so the TV calls again.
	ana.ws.close();
	await until(() => tvNow(tv)?.calling === true, 'the TV calls again');
});
