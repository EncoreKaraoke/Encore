// #4191: a TV whose socket drops mid-song plays on, and its redial's snapshot must not pull it back. `positionAt` is
// when `positionSec` was true (playhead.ts), so it is the time of the TV's last report, not the time of the snapshot:
// stamped "now" with a position the TV sent before the drop, the TV read the room's playhead as that old position and
// seeked back by the whole gap (stageAudio.ts `update`, past SEEK_JUMP_SEC). The real TV and room channels, over a
// loopback Bun server.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE, type ClientEvent } from '$lib/contract';
import type { TvSnapshot } from '$lib/contract/state';
import { playheadSec } from '$lib/playhead';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-redial-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp, serverHub } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { handlePlayerCommand } = await import('$lib/server/realtime/player');
const { AuthoritativeState } = await import('$lib/server/state/store');

type Frame = { t?: string; room?: unknown };
interface Client {
	ws: WebSocket;
	frames: Frame[];
}

const app = getApp();
let server: Server<SocketData>;

beforeAll(() => {
	const tv = createTvChannel(app);
	const room = createRoomChannel(app, tv);
	server = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const url = new URL(req.url);
			const data: SocketData = {
				role: 'tv',
				roomId: app.activeRoomId,
				tvId: url.searchParams.get('tv') ?? undefined,
				joinOrigin: url.origin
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
	room.bind(server);
});

afterAll(() => {
	void server?.stop(true);
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

async function until(ok: () => boolean, ms = 3_000): Promise<void> {
	const deadline = Date.now() + ms;
	while (!ok()) {
		if (Date.now() > deadline) throw new Error('timed out');
		await Bun.sleep(10);
	}
}

async function connect(tvId: string): Promise<Client> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?tv=${tvId}`);
	const client: Client = { ws, frames: [] };
	ws.onmessage = (m) => client.frames.push(JSON.parse(String(m.data)) as Frame);
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error(`screen ${tvId} did not open`));
	});
	ws.send(JSON.stringify({ t: 'hello' }));
	await until(() => client.frames.some((f) => f.t === 'snapshot'));
	return client;
}

const nowOf = (c: Client) => (c.frames.find((f) => f.t === 'snapshot')!.room as TvSnapshot).now!;

/** The singer on stage. */
let ana = '';

/** Ana's song playing on stage, 100 s long. */
function stageASong(): void {
	app.rooms.start(app.activeRoomId, app.now());
	ana = app.singers.create('Ana', 1, app.now(), app.activeRoomId).id;
	const deps = serverHub(app);
	deps.mediaById.set('m1', {
		id: 'm1',
		source: 'youtube',
		sourceRef: 'x',
		title: 'm1',
		durationSec: 100,
		stemStatus: 'ready',
		lyricsStatus: 'ready',
		instrumentalRef: 'derived/stems/m1-instrumental.flac',
		songProfile: EMPTY_SONG_PROFILE
	});
	app.media.upsert(deps.mediaById.get('m1')!);
	deps.state.hydrate([{ id: 't1', mediaId: 'm1', singerId: ana, status: 'queued', rotationSeq: 0, addedAt: 1 }], null);
	handlePlayerCommand({ cmd: 'play' }, deps);
}

test("a TV's redial mid-song is told the playhead it left, still running: not the old position as of now", async () => {
	// The TV first: a song that comes on stage with no TV holds at its start (#5513).
	const tv = await connect('tv-redial');
	stageASong();
	expect(app.state.playback).toMatchObject({ currentEntryId: 't1', isPlaying: true });
	tv.ws.send(JSON.stringify({ type: 'tv:telemetry', status: 'playing', positionSec: 30, entryId: 't1' }));
	await until(() => app.state.playback.positionSec === 30);
	const reportedAt = Date.now();

	// The wi-fi drops; the TV's audio plays on. It redials and says hello again.
	tv.ws.close();
	await Bun.sleep(400);
	const redialedAt = Date.now();
	const back = await connect('tv-redial');

	const now = nowOf(back);
	expect(now.state).toBe('playing');
	expect(now.positionSec).toBe(30);
	// The anchor is the report's time, so the playhead runs on from it: about 30.4 s, where the TV's audio is.
	expect(Date.parse(now.positionAt)).toBeLessThan(redialedAt);
	expect(Date.parse(now.positionAt)).toBeGreaterThanOrEqual(reportedAt - 1_000);
	expect(playheadSec(now, redialedAt)).toBeGreaterThan(30.3);
	back.ws.close();
});

test("the store keeps a report's time until the playhead moves, or stops or starts running", () => {
	const s = new AuthoritativeState();
	expect(s.positionAt, 'no report since boot').toBeNull();
	s.setPosition(12, 1_000);
	expect(s.positionAt).toBe(1_000);
	s.setPlayback({ keyShift: 2, guideLevel: 0.5 });
	expect(s.positionAt, 'a key or guide change leaves the song running from the report').toBe(1_000);
	for (const patch of [{ isPlaying: false }, { positionSec: 3 }, { currentEntryId: 'x' }, { introUntil: 5 }]) {
		s.setPosition(12, 1_000);
		s.setPlayback(patch);
		expect(s.positionAt, JSON.stringify(patch)).toBeNull();
	}
	s.setPosition(12, 1_000);
	s.setPosition(13);
	expect(s.positionAt, 'a report with no time (paused, or a stale page) is true now').toBeNull();
});

test('a seek re-anchors at its own moment: a report from before it never runs the clock on', async () => {
	const deps = serverHub(app, ana);
	const tv = await connect('tv-redial');
	tv.ws.send(JSON.stringify({ type: 'tv:telemetry', status: 'playing', positionSec: 50, entryId: 't1' }));
	await until(() => app.state.playback.positionSec === 50);
	await Bun.sleep(300);
	// A seek to 10 s lands; the TV has not reported since.
	const seekAt = Date.now();
	expect(handlePlayerCommand({ cmd: 'seek', positionSec: 10, entryId: 't1' }, deps)).toBeNull();
	expect(app.state.playback.positionSec).toBe(10);
	tv.ws.close();
	await Bun.sleep(100);
	const back = await connect('tv-redial');
	const now = nowOf(back);
	expect(now.positionSec).toBe(10);
	expect(Date.parse(now.positionAt)).toBeGreaterThanOrEqual(seekAt);
	back.ws.close();
});
