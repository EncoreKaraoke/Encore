// #4308: a phone is sent each cheer burst's `kind` and `at` only; `by` stays on the TV's copy (T-04's lane names who).
// The real room and TV channels, served by Bun on a loopback port: one phone, one TV, a song on stage, a reaction.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE, type ClientEvent, type Delta, type Media } from '$lib/contract';
import type { HubDeps } from '$lib/server/realtime/hub';
import { seedRows } from '$lib/server/db/test-db';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

const envBefore = { data: process.env.DATA_DIR };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-phone-cheers-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { emitNowPlaying } = await import('$lib/server/realtime/player');
const { deltasFor } = await import('$lib/server/realtime/room-diff');

type Burst = Record<string, unknown>;
type Frame = {
	t?: string;
	opId?: string;
	room?: { cheers?: { recent: Burst[] } };
	d?: { type: string; recent?: Burst[] }[];
};
interface Client {
	ws: WebSocket;
	frames: Frame[];
}

let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
let ana: { id: string; sessionToken: string };
let phoneWs: Ws | undefined;

// Still being made, so nothing here starts the song's timers on the process's one app.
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

beforeAll(() => {
	const app = getApp();
	seedRows(app.db, { media: ['m1'] });
	const tv = createTvChannel(app);
	room = createRoomChannel(app, tv);
	ana = app.singers.create('Ana', 1, app.now(), app.activeRoomId);
	server = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const isTv = new URL(req.url).searchParams.get('role') === 'tv';
			const data: SocketData = isTv
				? { role: 'tv', roomId: app.activeRoomId, tvId: 'tv4308', joinOrigin: new URL(req.url).origin }
				: { role: 'phone', singerId: ana.id, sessionToken: ana.sessionToken, roomId: app.activeRoomId };
			return srv.upgrade(req, { data }) ? undefined : new Response('no upgrade', { status: 400 });
		},
		websocket: {
			open(ws: Ws) {
				room.open(ws);
				if (ws.data.role === 'tv' && tv.refuseAtOpen(ws)) return;
				room.join(ws);
				if (ws.data.role === 'tv') tv.open(ws);
				else phoneWs = ws;
				room.present(ws);
			},
			message(ws: Ws, raw) {
				const decoded: unknown = JSON.parse(String(raw));
				const deps = room.depsFor(ws);
				if (ws.data.role === 'tv') tv.heard(ws);
				if (room.envelope(ws, decoded, deps) || decoded === null || typeof decoded !== 'object') return;
				if (ws.data.role === 'tv') tv.message(ws, decoded as ClientEvent, deps);
			},
			// As server.ts: a pong keeps the TV's link up past `TV_SILENT_MS` (#5736).
			pong: (ws: Ws) => tv.ponged(ws),
			close(ws: Ws) {
				if (ws.data.role === 'tv') tv.close(ws);
				room.close(ws);
			}
		}
	});
	room.bind(server);
});

afterAll(() => {
	getApp().state.hydrate([], null);
	getApp().state.setPlayback({ currentEntryId: null, isPlaying: false, positionSec: 0 });
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

async function until<T>(read: () => T | undefined, ms = 2_000): Promise<T | undefined> {
	const deadline = Date.now() + ms;
	for (;;) {
		const got = read();
		if (got !== undefined || Date.now() > deadline) return got;
		await Bun.sleep(20);
	}
}

async function connect(query: string): Promise<Client> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?${query}`);
	const client: Client = { ws, frames: [] };
	ws.onmessage = (m) => void client.frames.push(JSON.parse(String(m.data)) as Frame);
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error(`${query} did not open`));
	});
	ws.send(JSON.stringify({ t: 'hello' }));
	await until(() => client.frames.find((f) => f.t === 'snapshot'));
	return client;
}

function deps(): HubDeps {
	return {
		...room.depsFor(phoneWs!),
		mediaById: new Map([['m1', making]]),
		prepareAdd: undefined,
		onEntryAdded: undefined
	};
}

const cheersIn = (c: Client, from: number) =>
	c.frames
		.slice(from)
		.flatMap((f) => (f.t === 'delta' ? (f.d ?? []) : []))
		.findLast((x) => x.type === 'cheers' && (x.recent?.length ?? 0) > 0);

test("a phone's cheers carry each burst's kind and at, never who; the TV's still name who (#4308)", async () => {
	const app = getApp();
	const bo = app.singers.create('Bo', 2, app.now(), app.activeRoomId);
	app.state.hydrate(
		[{ id: 's1', singerId: bo.id, mediaId: 'm1', status: 'playing', rotationSeq: 0, addedAt: 0 }],
		null
	);
	app.state.setPlayback({ currentEntryId: 's1', isPlaying: true, positionSec: 10 });
	const phone = await connect('role=phone');
	const tv = await connect('role=tv');
	emitNowPlaying(deps());
	await Bun.sleep(300);

	const [pAt, tAt] = [phone.frames.length, tv.frames.length];
	room.envelope(phoneWs!, { t: 'cmd', opId: 'op-clap', op: { op: 'react', turnId: 's1', kind: 'clap' } }, deps());
	expect((await until(() => phone.frames.find((f) => f.opId === 'op-clap')))?.t).toBe('ack');

	// The TV's lane needs who sent each burst.
	const tvCheers = await until(() => cheersIn(tv, tAt));
	expect(tvCheers?.recent?.at(-1)).toMatchObject({ kind: 'clap', by: { singerId: ana.id } });

	// The phone's delta: `kind` and `at` only.
	const phoneCheers = await until(() => cheersIn(phone, pAt));
	expect(phoneCheers?.recent?.map((b) => Object.keys(b).sort())).toEqual([['at', 'kind']]);

	// And a phone's snapshot, as a reload or a resync sends it.
	const again = await connect('role=phone');
	const snap = again.frames.find((f) => f.t === 'snapshot')!;
	expect(snap.room?.cheers?.recent.map((b) => Object.keys(b).sort())).toEqual([['at', 'kind']]);

	for (const c of [phone, tv, again]) c.ws.close();
	await Bun.sleep(100);
});

test("a replay's cheers row, logged as the TV sees it, reaches a phone without who", () => {
	const at = new Date(0).toISOString();
	const logged: Delta[] = [
		{ type: 'cheers', people: 1, cheering: ['Ana'], recent: [{ kind: 'clap', by: { singerId: 'a' }, at }] }
	];
	expect(deltasFor(logged, 'b')).toEqual([
		{ type: 'cheers', people: 1, cheering: ['Ana'], recent: [{ kind: 'clap', at }] }
	]);
});

test("the fixture door's reaction ticker: a phone's row names no one, a TV's names who (#4308)", async () => {
	const phone = await connect('role=phone');
	const tv = await connect('role=tv');
	const [pAt, tAt] = [phone.frames.length, tv.frames.length];
	const at = new Date(0).toISOString();
	getApp().outbox.publishFixtureCheers('fixture', 1, {
		people: 1,
		cheering: ['Ana'],
		recent: [{ kind: 'love', by: { singerId: 'a' }, at }]
	});
	expect((await until(() => cheersIn(tv, tAt)))?.recent).toEqual([{ kind: 'love', by: { singerId: 'a' }, at }]);
	expect((await until(() => cheersIn(phone, pAt)))?.recent).toEqual([{ kind: 'love', at }]);
	for (const c of [phone, tv]) c.ws.close();
	await Bun.sleep(100);
});
