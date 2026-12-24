// #4242: a line op's queue `changed` signal already sent the room as the op left it, so the `nowplaying:changed` that follows it
// (reconcileOnReady) rebuilds no socket's view when it moves nothing; one that does move something still goes out.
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
const dataDir = mkdtempSync(join(tmpdir(), 'enc-one-broadcast-'));
process.env.DATA_DIR = dataDir;
const { ownApp, bootPassesDone } = await import('../own-app');
ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { emitNowPlaying } = await import('$lib/server/realtime/player');

type Frame = { t?: string; opId?: string; rev?: number; d?: { type: string; turn?: { id: string } }[] };

let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
let ana: { id: string; sessionToken: string };
let serverWs: Ws | undefined;
let client: WebSocket;
const frames: Frame[] = [];

// Still being made, so no op here can start the song and leave the player's timers on the process's one app.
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
	client.onmessage = (m) => void frames.push(JSON.parse(String(m.data)) as Frame);
	await new Promise<void>((resolve, reject) => {
		client.onopen = () => resolve();
		client.onerror = () => reject(new Error('the socket did not open'));
	});
	// A view to take deltas from, as a phone's hello gives it.
	room.envelope(serverWs!, { t: 'hello' }, room.depsFor(serverWs!));
	// #5679: a boot pass's `queue:sync` landed between the first test's two acks on a slow host, a rev more.
	await bootPassesDone(app);
	await Bun.sleep(50);
});

afterAll(() => {
	// One process may run other room tests after this one, on the same app: leave its line empty, nothing on stage.
	getApp().state.hydrate([], null);
	getApp().state.setPlayback({ currentEntryId: null, isPlaying: false, positionSec: 0 });
	client?.close();
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

async function until<T>(read: () => T | undefined): Promise<T | undefined> {
	for (let i = 0; i < 50; i++) {
		const got = read();
		if (got !== undefined) return got;
		await Bun.sleep(20);
	}
	return undefined;
}

function deps(): HubDeps {
	return {
		...room.depsFor(serverWs!),
		mediaById: new Map([['m1', making]]),
		prepareAdd: undefined,
		onEntryAdded: undefined
	};
}

test('#4242: a line op that moves nothing on stage is one broadcast: its ack is one rev past the last', async () => {
	getApp().state.hydrate(
		[
			{ id: 'e1', singerId: ana.id, mediaId: 'm1', status: 'queued', rotationSeq: 0, addedAt: 0 },
			{ id: 'e2', singerId: ana.id, mediaId: 'm1', status: 'queued', rotationSeq: 1, addedAt: 1 }
		],
		null
	);
	const move = (opId: string, turnId: string) =>
		room.envelope(serverWs!, { t: 'cmd', opId, op: { op: 'line.move', turnId, toIndex: 0 } }, deps());
	move('op-1', 'e2');
	const first = await until(() => frames.find((f) => f.opId === 'op-1'));
	move('op-2', 'e1');
	const second = await until(() => frames.find((f) => f.opId === 'op-2'));
	expect(first?.t).toBe('ack');
	expect(second?.t).toBe('ack');
	// The move's queue `changed` signal is the rev; the `nowplaying:changed` after it found nothing new and logged none.
	expect(second!.rev! - first!.rev!).toBe(1);
});

test('#4242: a line op publishes its queue changed signal before the nowplaying:changed, which the skip relies on', async () => {
	// The skip is safe only because the op's own publish already carried the change; were the order reversed, the
	// nowplaying:changed would find a moved room and the signal's broadcast would carry it instead, still one each.
	const seen: string[] = [];
	const d = deps();
	const publish = d.publish;
	d.publish = (e) => {
		seen.push(e.type === 'changed' ? `changed:${e.kind}` : e.type);
		publish(e);
	};
	room.envelope(serverWs!, { t: 'cmd', opId: 'op-order', op: { op: 'line.move', turnId: 'e2', toIndex: 0 } }, d);
	await until(() => frames.find((f) => f.opId === 'op-order'));
	expect(seen.indexOf('changed:queue')).toBeGreaterThanOrEqual(0);
	expect(seen.indexOf('changed:queue')).toBeLessThan(seen.indexOf('nowplaying:changed'));
});

test('#4242: a nowplaying:changed that finds the room moved still reaches every phone', async () => {
	const { state } = getApp();
	const at = frames.length;
	// A change no publish carried yet: only the nowplaying:changed below can tell the phone.
	state.applyQueueOp({
		op: 'line.add',
		entry: { id: 'e3', singerId: ana.id, mediaId: 'm1', status: 'queued', rotationSeq: 2, addedAt: 2 }
	});
	emitNowPlaying(deps());
	const told = await until(() =>
		frames.slice(at).find((f) => f.t === 'delta' && f.d?.some((x) => x.type === 'turn.upsert' && x.turn?.id === 'e3'))
	);
	expect(told).toBeDefined();
});

test('#5428 slice 6: a command that publishes twice is one rev, sent once it commits', async () => {
	const { state } = getApp();
	const add = (id: string, at: number) =>
		state.applyQueueOp({
			op: 'line.add',
			entry: { id, singerId: ana.id, mediaId: 'm1', status: 'queued', rotationSeq: at, addedAt: at }
		});
	const at = frames.length;
	state.atomically(() => {
		add('e7', 7);
		emitNowPlaying(deps());
		add('e8', 8);
		emitNowPlaying(deps());
	});
	const upserted = (f: Frame, id: string) => f.d?.some((x) => x.type === 'turn.upsert' && x.turn?.id === id);
	const told = await until(() => frames.slice(at).find((f) => f.t === 'delta' && upserted(f, 'e8')));
	// Each publish was a rev of its own: now the two adds are one, in one frame.
	expect(told && upserted(told, 'e7')).toBe(true);
	expect((told as { from?: number }).from).toBe(told!.rev);
});

test('a reaction sends each phone only the cheers row, and its view keeps the new cheers', async () => {
	const app = getApp();
	const bo = app.singers.create('Bo', 2, app.now(), app.activeRoomId);
	app.state.hydrate(
		[
			{ id: 's1', singerId: bo.id, mediaId: 'm1', status: 'playing', rotationSeq: 0, addedAt: 0 },
			{ id: 'e4', singerId: ana.id, mediaId: 'm1', status: 'queued', rotationSeq: 1, addedAt: 1 },
			{ id: 'e5', singerId: ana.id, mediaId: 'm1', status: 'queued', rotationSeq: 2, addedAt: 2 }
		],
		null
	);
	app.state.setPlayback({ currentEntryId: 's1', isPlaying: true, positionSec: 10 });
	// A full broadcast first, so the phone's view has Bo's song on stage.
	emitNowPlaying(deps());
	await Bun.sleep(400);
	const at = frames.length;
	room.envelope(serverWs!, { t: 'cmd', opId: 'op-clap', op: { op: 'react', turnId: 's1', kind: 'clap' } }, deps());
	expect((await until(() => frames.find((f) => f.opId === 'op-clap')))?.t).toBe('ack');
	const cheered = await until(() =>
		frames.slice(at).find((f) => f.t === 'delta' && f.d?.some((x) => x.type === 'cheers'))
	);
	// The sender's phone also gets its new recent row (NEW-01), on the same frame.
	expect(cheered?.d?.map((x) => x.type)).toEqual(['cheers', 'me.patch']);
	expect(cheered?.d?.find((x) => x.type === 'me.patch')).toMatchObject({ patch: { recentCheers: [{ kind: 'clap' }] } });
	// Were the phone's view left with the old cheers, the next op's delta would carry the cheers row again.
	const after = frames.length;
	room.envelope(serverWs!, { t: 'cmd', opId: 'op-mv', op: { op: 'line.move', turnId: 'e5', toIndex: 0 } }, deps());
	await until(() => frames.find((f) => f.opId === 'op-mv'));
	const moved = await until(() =>
		frames.slice(after).find((f) => f.t === 'delta' && f.d?.some((x) => x.type === 'turn.upsert'))
	);
	expect(moved).toBeDefined();
	const deltas = frames.slice(after).filter((f) => f.t === 'delta');
	expect(deltas.some((f) => f.d?.some((x) => x.type === 'cheers' || x.type === 'me.patch'))).toBe(false);
});

test('a reaction builds no room: a change no publish carried yet waits for the next broadcast, which sends it once', async () => {
	const app = getApp();
	emitNowPlaying(deps());
	await Bun.sleep(400);
	app.state.applyQueueOp({
		op: 'line.add',
		entry: { id: 'e6', singerId: ana.id, mediaId: 'm1', status: 'queued', rotationSeq: 3, addedAt: 3 }
	});
	const at = frames.length;
	room.envelope(serverWs!, { t: 'cmd', opId: 'op-love', op: { op: 'react', turnId: 's1', kind: 'love' } }, deps());
	const loved = await until(() =>
		frames.slice(at).find((f) => f.t === 'delta' && f.d?.some((x) => x.type === 'cheers'))
	);
	expect(loved?.d?.map((x) => x.type)).toEqual(['cheers', 'me.patch']);
	const added = (f: Frame) => f.t === 'delta' && f.d?.some((x) => x.type === 'turn.upsert' && x.turn?.id === 'e6');
	const after = frames.length;
	room.envelope(serverWs!, { t: 'cmd', opId: 'op-mv2', op: { op: 'line.move', turnId: 'e4', toIndex: 0 } }, deps());
	await until(() => frames.find((f) => f.opId === 'op-mv2'));
	await until(() => frames.slice(after).find(added));
	await Bun.sleep(100);
	expect(frames.slice(after).filter(added).length).toBe(1);
});

test('AT-BE-09 (#5933): with Cheers on an emoji is a cheer and leads the sender’s row; with it off the op is refused', async () => {
	const app = getApp();
	type Seen = Omit<Frame, 'd'> & {
		code?: string;
		d?: { type: string; recent?: { kind: string }[]; patch?: unknown }[];
	};
	const at = frames.length;
	room.envelope(
		serverWs!,
		{ t: 'cmd', opId: 'op-tada', op: { op: 'react', turnId: 's1', kind: 'emoji', emoji: '🎉' } },
		deps()
	);
	expect((await until(() => frames.find((f) => f.opId === 'op-tada')))?.t).toBe('ack');
	const cheered = (await until(() =>
		frames.slice(at).find((f) => f.t === 'delta' && f.d?.some((x) => x.type === 'cheers'))
	)) as Seen | undefined;
	expect(cheered?.d?.find((x) => x.type === 'cheers')?.recent?.at(-1)?.kind).toBe('emoji');
	// The earlier tests' love and clap stay behind it.
	expect(cheered?.d?.find((x) => x.type === 'me.patch')?.patch).toEqual({
		recentCheers: [{ kind: 'emoji', emoji: '🎉' }, { kind: 'love' }, { kind: 'clap' }]
	});
	// NG-073: no emoji switch of its own; the one Cheers switch refuses it.
	app.settings.setRoom({ tvReactions: false }, app.activeRoomId);
	try {
		room.envelope(
			serverWs!,
			{ t: 'cmd', opId: 'op-tada2', op: { op: 'react', turnId: 's1', kind: 'emoji', emoji: '🎉' } },
			deps()
		);
		const refused = (await until(() => frames.find((f) => f.opId === 'op-tada2'))) as Seen | undefined;
		expect(refused).toMatchObject({ t: 'reject', code: 'forbidden' });
	} finally {
		app.settings.setRoom({ tvReactions: true }, app.activeRoomId);
	}
});
