// #5987: a broadcast that moves the stage (a song starts or ends) turns the phase clock at once, so a switch due
// between songs is not left to the next 10 s tick. The real room channel, served by Bun on a loopback port.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE, type Media } from '$lib/contract';
import type { HubDeps } from '$lib/server/realtime/hub';
import { seedRows } from '$lib/server/db/test-db';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = { data: process.env.DATA_DIR };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-stage-phase-tick-'));
process.env.DATA_DIR = dataDir;
const { ownApp, bootPassesDone } = await import('../own-app');
ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { emitNowPlaying } = await import('$lib/server/realtime/player');

let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
let ana: { id: string; sessionToken: string };
let serverWs: Ws | undefined;
let client: WebSocket;
let ticks = 0;
let tickBefore: (() => unknown) | undefined;

// Still being made, so nothing here starts the player's timers on the process's one app.
const making: Media = {
	id: 'm1',
	source: 'youtube',
	sourceRef: 'x',
	title: 'm1',
	durationSec: 100,
	stemStatus: 'queued',
	lyricsStatus: 'ready',
	instrumentalRef: undefined,
	songProfile: EMPTY_SONG_PROFILE
};

beforeAll(async () => {
	const app = getApp();
	seedRows(app.db, { media: ['m1'] });
	room = createRoomChannel(app, createTvChannel(app));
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
				serverWs = ws;
			},
			message() {},
			close(ws: Ws) {
				room.close(ws);
			}
		}
	});
	room.bind(server);
	client = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
	await new Promise<void>((resolve, reject) => {
		client.onopen = () => resolve();
		client.onerror = () => reject(new Error('the socket did not open'));
	});
	room.envelope(serverWs!, { t: 'hello' }, room.depsFor(serverWs!));
	await bootPassesDone(app);
	await Bun.sleep(50);
	// Count the clock's turns; the room's phase tick reads `app.phases.tick` each time it runs.
	const phases = app.phases as unknown as { tick: (...a: unknown[]) => unknown };
	const tick = phases.tick.bind(phases);
	tickBefore = phases.tick;
	phases.tick = (...a: unknown[]) => {
		ticks++;
		return tick(...a);
	};
});

afterAll(() => {
	const app = getApp();
	if (tickBefore) (app.phases as unknown as { tick: () => unknown }).tick = tickBefore;
	// One process may run other room tests after this one, on the same app: leave its line empty, nothing on stage.
	app.state.hydrate([], null);
	app.state.setPlayback({ currentEntryId: null, isPlaying: false, positionSec: 0 });
	client?.close();
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

function deps(): HubDeps {
	return {
		...room.depsFor(serverWs!),
		mediaById: new Map([['m1', making]]),
		prepareAdd: undefined,
		onEntryAdded: undefined
	};
}

async function ticked(from: number): Promise<boolean> {
	// Well inside the 10 s interval: only the stage move can turn the clock this soon.
	for (let i = 0; i < 25; i++) {
		if (ticks > from) return true;
		await Bun.sleep(20);
	}
	return false;
}

test('a song taking the stage turns the phase clock at once, and so does the stage emptying', async () => {
	const app = getApp();
	app.state.hydrate(
		[{ id: 's1', singerId: ana.id, mediaId: 'm1', status: 'playing', rotationSeq: 0, addedAt: 0 }],
		null
	);
	app.state.setPlayback({ currentEntryId: 's1', isPlaying: true, positionSec: 0 });
	let from = ticks;
	emitNowPlaying(deps());
	expect(await ticked(from)).toBe(true);

	app.state.hydrate([], null);
	app.state.setPlayback({ currentEntryId: null, isPlaying: false, positionSec: 0 });
	from = ticks;
	emitNowPlaying(deps());
	expect(await ticked(from)).toBe(true);
});

test('a broadcast that leaves the stage where it was does not turn the clock', async () => {
	const app = getApp();
	app.state.applyQueueOp({
		op: 'line.add',
		entry: { id: 'e1', singerId: ana.id, mediaId: 'm1', status: 'queued', rotationSeq: 1, addedAt: 1 }
	});
	const from = ticks;
	emitNowPlaying(deps());
	expect(await ticked(from)).toBe(false);
});
