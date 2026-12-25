// ENC-API-137 (D-37): `turn.you-up` goes to every phone of the turn's singer and, on a joined duet, of its partner, once,
// when the TV starts the song; never to anyone else. The real room channel, served by Bun on a loopback port.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE, type Media } from '$lib/contract';
import type { Delta } from '$lib/contract/state';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';
import { seedRows } from '$lib/server/db/test-db';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = { data: process.env.DATA_DIR };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-youup-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { handlePlayerCommand, handleTelemetry, unskip } = await import('$lib/server/realtime/player');

type Who = 'ana' | 'ben' | 'cy';
type Frame = { t?: string; d?: Delta[] };

let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
let anaSide: Ws | undefined;
const singers = {} as Record<Who, { id: string; sessionToken: string }>;
const heard: Record<Who, Frame[]> = { ana: [], ben: [], cy: [] };
const clients: WebSocket[] = [];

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

beforeAll(async () => {
	const app = getApp();
	seedRows(app.db, { media: ['m1'] });
	app.rooms.start(app.activeRoomId, app.now()); // past H-03's Start the party (CLN-001)
	// The phase clock off: after the late time an auto switch holds a song's end for T-09, so t4's intro would wait
	// on the wall clock.
	app.rooms.setPhase(app.activeRoomId, { mode: 'manual' });
	const tv = createTvChannel(app);
	room = createRoomChannel(app, tv);
	singers.ana = app.singers.create('Ana', 1, app.now(), app.activeRoomId);
	singers.ben = app.singers.create('Ben', 2, app.now(), app.activeRoomId);
	singers.cy = app.singers.create('Cy', 3, app.now(), app.activeRoomId);
	server = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const who = new URL(req.url).searchParams.get('as') as Who;
			const data: SocketData = {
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
				room.join(ws);
				room.present(ws);
				if (ws.data.singerId === singers.ana.id) anaSide = ws;
			},
			message(ws: Ws, raw) {
				room.envelope(ws, JSON.parse(String(raw)), room.depsFor(ws));
			},
			close(ws: Ws) {
				room.close(ws);
			}
		}
	});
	room.bind(server);
	for (const who of ['ana', 'ben', 'cy'] as const) {
		const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?as=${who}`);
		clients.push(ws);
		ws.onmessage = (m) => heard[who].push(JSON.parse(String(m.data)) as Frame);
		await new Promise<void>((resolve, reject) => {
			ws.onopen = () => resolve();
			ws.onerror = () => reject(new Error(`${who}'s socket did not open`));
		});
		ws.send(JSON.stringify({ t: 'hello' }));
	}
});

afterAll(() => {
	// The app is one per process: leave no song on stage and no queue for the next file (tv-test-scene.test.ts).
	if (anaSide) {
		const { state } = room.depsFor(anaSide);
		state.hydrate([], null);
		state.setPlayback({ currentEntryId: null, isPlaying: false });
	}
	for (const ws of clients) ws.close();
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

const youUps = (who: Who) => heard[who].flatMap((f) => (f.d ?? []).filter((d) => d.type === 'turn.you-up'));

test('turn.you-up reaches the singer and the joined partner, once each, and nobody else', async () => {
	const deps = room.depsFor(anaSide!);
	deps.mediaById.set('m1', media('m1'));
	// Ana's turn, with Ben joined as her partner; Cy is in the room.
	deps.state.hydrate(
		[
			{
				id: 't1',
				mediaId: 'm1',
				singerId: singers.ana.id,
				status: 'queued',
				rotationSeq: 0,
				addedAt: 1,
				partnerId: singers.ben.id,
				duet: { state: 'joined' }
			}
		],
		null
	);
	handlePlayerCommand({ cmd: 'play' }, deps);
	expect(deps.state.playback.currentEntryId).toBe('t1');
	// The TV's first frame of the song: the start is confirmed, and that is the moment.
	handleTelemetry({ entryId: 't1', positionSec: 1, playing: true }, deps);
	handleTelemetry({ entryId: 't1', positionSec: 2, playing: true }, deps);
	const deadline = Date.now() + 2_000;
	while (youUps('ana').length === 0 || youUps('ben').length === 0) {
		if (Date.now() > deadline) throw new Error('the singers never heard turn.you-up');
		await Bun.sleep(10);
	}
	await Bun.sleep(400); // past the coalescing window, so a late copy would have arrived
	expect(youUps('ana')).toEqual([{ type: 'turn.you-up', turnId: 't1' }]);
	expect(youUps('ben')).toEqual([{ type: 'turn.you-up', turnId: 't1' }]);
	expect(youUps('cy')).toEqual([]);
});

test("a skip's Undo puts the song back without a second turn.you-up when the TV confirms it", async () => {
	const deps = room.depsFor(anaSide!);
	const row = (id: string, singerId: string, seq: number) =>
		({ id, mediaId: 'm1', singerId, status: 'queued', rotationSeq: seq, addedAt: seq + 10 }) as const;
	deps.state.hydrate([row('t3', singers.ana.id, 0), row('t4', singers.cy.id, 1)], null);
	deps.state.setPlayback({ currentEntryId: null, isPlaying: false });
	const told = (who: Who, turnId: string) => youUps(who).filter((d) => 'turnId' in d && d.turnId === turnId).length;
	const until = async (ok: () => boolean, what: string) => {
		const deadline = Date.now() + 2_000;
		while (!ok()) {
			if (Date.now() > deadline) throw new Error(what);
			await Bun.sleep(10);
		}
	};
	handlePlayerCommand({ cmd: 'play' }, deps);
	handleTelemetry({ entryId: 't3', positionSec: 1, playing: true }, deps);
	await until(() => told('ana', 't3') === 1, 'Ana never heard turn.you-up for t3');
	const skipped = { ...deps.state.entries.find((e) => e.id === 't3')! };
	handlePlayerCommand({ cmd: 'skip', entryId: 't3' }, deps);
	await until(() => told('cy', 't4') === 1, "Cy never heard turn.you-up for t4's intro");
	unskip(deps, skipped, 't4', {
		positionSec: 30,
		intro: false,
		paused: false,
		pausedBy: null,
		sound: { keyShift: 0, guideLevel: null }
	});
	// The TV plays the song it was given back: its confirm is not a new start.
	handleTelemetry({ entryId: 't3', positionSec: 31, playing: true }, deps);
	handleTelemetry({ entryId: 't3', positionSec: 32, playing: true }, deps);
	await until(() => deps.state.playback.startedId === 't3', 'the TV never confirmed t3 again');
	await Bun.sleep(400); // past the coalescing window, so a late copy would have arrived
	expect(told('ana', 't3')).toBe(1);
	expect(told('cy', 't4')).toBe(1);
});

test("#6237: the next turn's phone is told it's up after the song playing, again on a reconnect, and untold once it starts", async () => {
	const deps = room.depsFor(anaSide!);
	const row = (id: string, singerId: string, seq: number) =>
		({ id, mediaId: 'm1', singerId, status: 'queued', rotationSeq: seq, addedAt: seq + 20 }) as const;
	deps.state.hydrate([row('t5', singers.ana.id, 0), row('t6', singers.cy.id, 1)], null);
	deps.state.setPlayback({ currentEntryId: null, isPlaying: false });
	const upAfter = (who: Who) =>
		heard[who].flatMap((f) =>
			(f.d ?? []).flatMap((d) => (d.type === 'me.patch' && 'upAfter' in d.patch ? [d.patch.upAfter] : []))
		);
	const until = async (ok: () => boolean, what: string) => {
		const deadline = Date.now() + 2_000;
		while (!ok()) {
			if (Date.now() > deadline) throw new Error(what);
			await Bun.sleep(10);
		}
	};
	handlePlayerCommand({ cmd: 'play' }, deps);
	handleTelemetry({ entryId: 't5', positionSec: 1, playing: true }, deps);
	const told = { turnId: 't6', afterTurnId: 't5' };
	await until(() => upAfter('cy').some((u) => u?.turnId === 't6'), 'Cy was never told t6 is up after t5');
	expect(upAfter('cy').at(-1)).toEqual(told);
	expect(upAfter('ana').some((u) => u?.turnId === 't6')).toBe(false);
	expect(upAfter('ben').some((u) => u?.turnId === 't6')).toBe(false);
	// A phone that comes back while it holds hears it in its snapshot.
	const again = new WebSocket(`ws://127.0.0.1:${server.port}/ws?as=cy`);
	clients.push(again);
	const snapshot = new Promise<{ me: { upAfter?: unknown } }>((resolve) => {
		again.onmessage = (m) => {
			const f = JSON.parse(String(m.data)) as { t?: string; room?: { me: { upAfter?: unknown } } };
			if (f.t === 'snapshot' && f.room) resolve(f.room);
		};
	});
	await new Promise<void>((resolve) => (again.onopen = () => resolve()));
	again.send(JSON.stringify({ t: 'hello' }));
	expect((await snapshot).me.upAfter).toEqual(told);
	// Ana's song ends: Cy's is on stage, so "up after this" is over.
	handlePlayerCommand({ cmd: 'skip', entryId: 't5' }, deps);
	await until(() => upAfter('cy').at(-1) === null, 'Cy was never untold once t6 came on stage');
});

test('#6237: a phone that resumes from its rev after the stage moved on is untold, not left with the old one', async () => {
	const deps = room.depsFor(anaSide!);
	const row = (id: string, singerId: string, seq: number) =>
		({ id, mediaId: 'm1', singerId, status: 'queued', rotationSeq: seq, addedAt: seq + 30 }) as const;
	deps.state.hydrate([row('t7', singers.ana.id, 0), row('t8', singers.cy.id, 1)], null);
	deps.state.setPlayback({ currentEntryId: null, isPlaying: false });
	type Seen = { t?: string; epoch?: string; rev?: number; d?: Delta[] };
	const last = (who: Who) => (heard[who] as Seen[]).findLast((f) => f.t === 'delta' && f.rev !== undefined);
	const told = () =>
		(heard.cy as Seen[]).some((f) =>
			(f.d ?? []).some((d) => d.type === 'me.patch' && d.patch.upAfter?.turnId === 't8')
		);
	const until = async (ok: () => boolean, what: string) => {
		const deadline = Date.now() + 2_000;
		while (!ok()) {
			if (Date.now() > deadline) throw new Error(what);
			await Bun.sleep(10);
		}
	};
	handlePlayerCommand({ cmd: 'play' }, deps);
	handleTelemetry({ entryId: 't7', positionSec: 1, playing: true }, deps);
	await until(told, 'Cy was never told t8 is up after t7');
	const { epoch, rev } = last('cy')!;
	// The phone drops off, holding t8's "up after this"; meanwhile t7 ends and t8 takes the stage.
	handlePlayerCommand({ cmd: 'skip', entryId: 't7' }, deps);
	await until(() => deps.state.playback.currentEntryId === 't8', 't8 never came on stage');
	await until(() => (last('ana')?.rev ?? 0) > rev!, 'the room never moved past the dropped rev');
	const back = new WebSocket(`ws://127.0.0.1:${server.port}/ws?as=cy`);
	clients.push(back);
	const answer = new Promise<Seen>((resolve) => {
		back.onmessage = (m) => {
			const f = JSON.parse(String(m.data)) as Seen;
			if (f.t === 'delta' || f.t === 'snapshot') resolve(f);
		};
	});
	await new Promise<void>((resolve) => (back.onopen = () => resolve()));
	back.send(JSON.stringify({ t: 'hello', epoch, rev, viewer: singers.cy.id }));
	const f = await answer;
	// A replay, its `me` last: the key is there, null, so the phone's merge drops the old one.
	expect(f.t).toBe('delta');
	const me = f.d?.findLast((d) => d.type === 'me.patch');
	expect(me && 'upAfter' in me.patch && me.patch.upAfter).toBeNull();
});
