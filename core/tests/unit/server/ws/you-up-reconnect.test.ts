// #4628 (D-37): a phone of the singer or joined partner that (re)connects while the turn waits in its intro is sent the
// `turn.you-up` its old socket had, once per start per socket; nobody else is. The real room channel, on loopback.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE, type Media } from '$lib/contract';
import type { Delta } from '$lib/contract/state';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-youup-redial-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { handlePlayerCommand } = await import('$lib/server/realtime/player');

type Who = 'ana' | 'ben' | 'cy';
type Frame = { t?: string; d?: Delta[]; e?: { kind?: string; turnId?: string } };

const app = getApp();
let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
let anySide: Ws | undefined;
const singers = {} as Record<Who, { id: string; sessionToken: string }>;
const clients: WebSocket[] = [];

const media: Media = {
	id: 'redial-m1',
	source: 'youtube',
	sourceRef: 'x',
	title: 'm1',
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/redial-m1-instrumental.flac',
	songProfile: EMPTY_SONG_PROFILE
};

beforeAll(() => {
	app.rooms.start(app.activeRoomId, app.now()); // past H-03's Start the party (CLN-001)
	room = createRoomChannel(app, createTvChannel(app));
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
				anySide = ws;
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
});

afterAll(() => {
	// The app is one per process: leave no song on stage and no queue for the next file.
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

/** A phone socket for `who`, said hello on; its frames land in the returned list. */
async function phone(who: Who): Promise<{ ws: WebSocket; heard: Frame[] }> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?as=${who}`);
	clients.push(ws);
	const heard: Frame[] = [];
	ws.onmessage = (m) => heard.push(JSON.parse(String(m.data)) as Frame);
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error(`${who}'s socket did not open`));
	});
	ws.send(JSON.stringify({ t: 'hello', start: true }));
	await until(() => heard.some((f) => f.t === 'snapshot'), `${who}'s snapshot`);
	return { ws, heard };
}

async function until(done: () => boolean, what: string): Promise<void> {
	const deadline = Date.now() + 2_000;
	while (!done()) {
		if (Date.now() > deadline) throw new Error(`never: ${what}`);
		await Bun.sleep(10);
	}
}

/** Every `turn.you-up` a socket heard, as a delta or as an event, by turn. */
const youUps = (heard: Frame[]) =>
	heard.flatMap((f) => [
		...(f.d ?? []).filter((d) => d.type === 'turn.you-up').map((d) => ('turnId' in d ? d.turnId : '')),
		...(f.t === 'event' && f.e?.kind === 'turn.you-up' ? [f.e.turnId] : [])
	]);

test('a phone of the singer or partner that redials during the intro is told once; a bystander never', async () => {
	const ana1 = await phone('ana');
	const cy1 = await phone('cy');
	const deps = room.depsFor(anySide!);
	deps.mediaById.set(media.id, media);
	app.media.indexRow(media);
	deps.state.hydrate(
		[
			{
				id: 'redial-t1',
				mediaId: media.id,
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
	deps.state.setPlayback({ isPlaying: false, introUntil: app.now() + 30_000 });
	deps.publish({ type: 'playback:state', state: deps.state.playback, rev: deps.state.rev });
	await until(() => youUps(ana1.heard).length > 0, "Ana's first phone hears you-up");

	// Ana's phone slept and redials; Ben's first socket opens only now, mid-intro.
	const ana2 = await phone('ana');
	const ben = await phone('ben');
	const cy2 = await phone('cy');
	await until(() => youUps(ana2.heard).length > 0 && youUps(ben.heard).length > 0, 'the redials hear you-up');
	// A second hello and a resync on the same socket are not a new start.
	ana2.ws.send(JSON.stringify({ t: 'hello', start: true }));
	ana2.ws.send(JSON.stringify({ t: 'resync' }));
	ana1.ws.send(JSON.stringify({ t: 'resync' }));
	await Bun.sleep(1_200); // past the snapshot pacer and the coalescing window, so a late copy would have arrived

	expect(youUps(ana1.heard)).toEqual(['redial-t1']);
	expect(youUps(ana2.heard)).toEqual(['redial-t1']);
	expect(youUps(ben.heard)).toEqual(['redial-t1']);
	expect(youUps(ana2.heard.filter((f) => f.t === 'event'))).toEqual(['redial-t1']);
	expect(youUps(cy1.heard)).toEqual([]);
	expect(youUps(cy2.heard)).toEqual([]);
});

test('#5347: a phone of the singer that comes back once the song plays, or while it is paused, is told once', async () => {
	const deps = room.depsFor(anySide!);
	// The intro is over and the TV has started the song: what a phone away through the start comes back to.
	deps.state.setPlayback({ isPlaying: true, introUntil: null, startedId: 'redial-t1' });
	deps.publish({ type: 'playback:state', state: deps.state.playback, rev: deps.state.rev });
	const playing = await phone('ana');
	const cy = await phone('cy');
	await until(() => youUps(playing.heard).length > 0, 'the phone back mid-song hears you-up');
	playing.ws.send(JSON.stringify({ t: 'resync' }));

	deps.state.setPlayback({ isPlaying: false });
	deps.publish({ type: 'playback:state', state: deps.state.playback, rev: deps.state.rev });
	const paused = await phone('ana');
	await until(() => youUps(paused.heard).length > 0, 'the phone back while paused hears you-up');
	await Bun.sleep(1_200);

	expect(youUps(playing.heard)).toEqual(['redial-t1']);
	expect(youUps(paused.heard)).toEqual(['redial-t1']);
	expect(youUps(cy.heard)).toEqual([]);

	// Once the song has left the stage, a phone back is told nothing.
	deps.state.setPlayback({ currentEntryId: null, isPlaying: false });
	deps.publish({ type: 'playback:state', state: deps.state.playback, rev: deps.state.rev });
	const after = await phone('ana');
	await Bun.sleep(600);
	expect(youUps(after.heard)).toEqual([]);
});
