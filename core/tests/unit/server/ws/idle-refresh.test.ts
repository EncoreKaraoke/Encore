// #3958: one publish sink. Up for grabs rides `queue:sync`, sent once when the line goes empty; a phone's socket
// command emptying it now refreshes it too, as the same change over HTTP always did, and neither path does it twice.
// The real room channel, served by Bun on a loopback port.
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
const dataDir = mkdtempSync(join(tmpdir(), 'enc-idle-'));
process.env.DATA_DIR = dataDir;
const { ownApp, bootPassesDone } = await import('../own-app');
ownApp();

const { getApp, roomSyncOf, serverHub } = await import('$lib/server/app');
const { handleQueueCommand } = await import('$lib/server/realtime/hub');
const { handleTelemetry } = await import('$lib/server/realtime/player');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');

type Frame = { t?: string; opId?: string };

let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
let ana: { id: string; sessionToken: string };
let client: WebSocket;
let serverWs: Ws | undefined;
const frames: Frame[] = [];
let upForGrabsBefore: ReturnType<typeof getApp>['upForGrabs'];
/** Each time Up for grabs was read for a line that just went empty. */
let refreshes = 0;

// Still being made, so nothing here starts a song and leaves the player's timers on the process's one app.
const media: Media = {
	id: 'm1',
	source: 'youtube',
	sourceRef: 'x',
	title: 'm1',
	durationSec: 100,
	stemStatus: 'queued',
	lyricsStatus: 'ready',
	songProfile: EMPTY_SONG_PROFILE
};

beforeAll(async () => {
	const app = getApp();
	upForGrabsBefore = app.upForGrabs;
	app.upForGrabs = (emptied) => {
		if (emptied) refreshes++;
		return [];
	};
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
	client.onmessage = (m) => void frames.push(JSON.parse(String(m.data)) as Frame);
	await new Promise<void>((resolve, reject) => {
		client.onopen = () => resolve();
		client.onerror = () => reject(new Error('the socket did not open'));
	});
	// #5715: a boot pass refreshes Up for grabs as the line going empty; landing in a test's ack wait, it was one more.
	await bootPassesDone(app);
	await Bun.sleep(50);
});

afterAll(() => {
	const app = getApp();
	app.upForGrabs = upForGrabsBefore;
	// One process may run other room tests after this one, on the same app: leave its line empty, nothing on stage.
	app.state.hydrate([], null);
	client?.close();
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

/** Ana's one turn in line, published as its add would have been, so the sink knows the line is not empty. */
function oneTurn(id: string): void {
	const app = getApp();
	app.state.hydrate([{ id, singerId: ana.id, mediaId: 'm1', status: 'queued', rotationSeq: 0, addedAt: 0 }], null);
	app.publish(roomSyncOf(app));
	refreshes = 0;
}

async function ackOf(opId: string): Promise<Frame | undefined> {
	for (let i = 0; i < 50; i++) {
		const got = frames.find((f) => f.opId === opId);
		if (got) return got;
		await Bun.sleep(20);
	}
}

test('#3958: a phone removing the last turn over the socket refreshes Up for grabs once', async () => {
	oneTurn('e1');
	const deps: HubDeps = { ...room.depsFor(serverWs!), mediaById: new Map([['m1', media]]) };
	room.envelope(serverWs!, { t: 'cmd', opId: 'op-i1', op: { op: 'line.remove', turnId: 'e1' } }, deps);
	expect(await ackOf('op-i1')).toMatchObject({ t: 'ack' });
	expect(getApp().state.entries).toHaveLength(0);
	expect(refreshes).toBe(1);
});

test('#3958 (#3985 review): the TV ending a song, which puts the last waiting turn on stage, refreshes it once', () => {
	// A turn on stage is not waiting, so the line goes idle as the last waiting one goes on, not when it ends.
	const app = getApp();
	seedRows(app.db, { media: ['m1', 'm2'] });
	app.rooms.start(app.activeRoomId, app.now()); // past H-03's Start the party, so the stage takes the next turn
	app.state.hydrate(
		[
			{ id: 'e3', singerId: ana.id, mediaId: 'm1', status: 'playing', rotationSeq: 0, addedAt: 0 },
			{ id: 'e4', singerId: ana.id, mediaId: 'm2', status: 'queued', rotationSeq: 1, addedAt: 1 }
		],
		{ ...app.state.playback, currentEntryId: 'e3', isPlaying: true }
	);
	app.publish(roomSyncOf(app));
	refreshes = 0;
	// What tv.ts hands a seated TV's `tv:telemetry`: the room's deps for that socket.
	const ready: Media = {
		...media,
		id: 'm2',
		stemStatus: 'ready',
		instrumentalRef: 'derived/stems/m2-instrumental.flac'
	};
	const deps: HubDeps = {
		...room.depsFor(serverWs!),
		mediaById: new Map([
			['m1', media],
			['m2', ready]
		])
	};
	handleTelemetry({ positionSec: 100, ended: true, entryId: 'e3' }, deps);
	expect(app.state.playback.currentEntryId).toBe('e4');
	expect(refreshes).toBe(1);
});

test('#3958: the same remove over HTTP still refreshes it once, not twice', () => {
	oneTurn('e2');
	const deps: HubDeps = { ...serverHub(getApp(), ana.id), mediaById: new Map([['m1', media]]) };
	expect(handleQueueCommand({ clientOpId: 'op-i2', op: { op: 'line.remove', id: 'e2' } }, deps)).toBe(true);
	expect(getApp().state.entries).toHaveLength(0);
	expect(refreshes).toBe(1);
});
