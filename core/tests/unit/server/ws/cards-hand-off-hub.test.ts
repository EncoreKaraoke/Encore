// #5264, on the real room and TV channels over a loopback Bun server: a phase picked mid-song with turns queued
// switches as song 1 ends, and the TV gets the new phase with song 2, with a TV or none. #6052: no between-songs card
// (T-09, T-10, T-11) holds the gap any more. And the notices about the song that ended leave with it.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE, type ClientEvent, type Media, type Phase } from '$lib/contract';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-5264-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { handlePlayerCommand, handleTelemetry } = await import('$lib/server/realtime/player');

type D = { type: string; scene?: string; [k: string]: unknown };
type Frame = { t?: string; d?: D[] };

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
	room.bind(s);
	return s;
}

async function connect(query: string): Promise<{ ws: WebSocket; frames: Frame[] }> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?${query}`);
	const frames: Frame[] = [];
	ws.onmessage = (m) => frames.push(JSON.parse(String(m.data)) as Frame);
	await new Promise<void>((resolve) => (ws.onopen = () => resolve()));
	ws.send(JSON.stringify({ t: 'hello' }));
	sockets.push(ws);
	return { ws, frames };
}

const deltas = (frames: Frame[]) => frames.flatMap((f) => (f.t === 'delta' ? (f.d ?? []) : []));
async function until(ok: () => boolean, ms = 3_000): Promise<boolean> {
	const deadline = Date.now() + ms;
	while (!ok() && Date.now() < deadline) await Bun.sleep(5);
	return ok();
}

let night = 0;
/** Song 1 on stage with two turns behind it, and a phase other than the room's picked by hand mid-song. */
function songOneWithAPick(first = ana.id, rest = ana.id): { to: Phase; ids: string[] } {
	const deps = room.depsFor(phoneSide!);
	const n = ++night;
	const ids = [1, 2, 3].map((i) => `h${n}-m${i}`);
	for (const id of ids) {
		deps.mediaById.set(id, media(id));
		app.media.upsert(media(id));
	}
	deps.state.hydrate(
		ids.map((mediaId, i) => ({
			id: `h${n}-t${i + 1}`,
			mediaId,
			singerId: i === 0 ? first : rest,
			status: 'queued' as const,
			rotationSeq: i,
			addedAt: i + 1
		})),
		null
	);
	// The last night's song 2 left the stage: this one starts clear.
	deps.state.setPlayback({ currentEntryId: null, isPlaying: false, introUntil: null });
	handlePlayerCommand({ cmd: 'play' }, deps);
	expect(deps.state.playback.currentEntryId).toBe(`h${n}-t1`);
	const to: Phase = app.phases.view().phase === 'late' ? 'peak' : 'late';
	app.outbox.phaseChanged(app.phases.pick(to, { singerId: ana.id }));
	expect(app.phases.view().phase).not.toBe(to);
	return { to, ids: ids.map((_, i) => `h${n}-t${i + 1}`) };
}

beforeAll(() => void (server = serve()));
afterAll(() => {
	for (const ws of sockets) ws.close();
	void server?.stop(true);
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

test('with no TV, the held phase applies as song 1 ends and song 2 starts in the same hand-off', async () => {
	await connect('as=ana');
	await Bun.sleep(50);
	const deps = room.depsFor(phoneSide!);
	const { to, ids } = songOneWithAPick();
	handleTelemetry({ entryId: ids[0], positionSec: 100, ended: true }, deps);
	expect(app.phases.view().phase).toBe(to);
	expect(deps.state.playback.currentEntryId).toBe(ids[1]);
});

test('#5359: a skip taken back by its Undo takes its Skipped notice off the TV with it', async () => {
	const phone = await connect('as=ana');
	const tv = await connect('role=tv');
	await Bun.sleep(50);
	const deps = room.depsFor(phoneSide!);
	// Someone else's song, and someone else's next: skipping your own, or to your own, has no Undo (#4639).
	const bo = app.singers.create('Bo', 2, app.now(), app.activeRoomId).id;
	const { ids } = songOneWithAPick(bo, bo);
	const lastNotices = () =>
		deltas(tv.frames)
			.filter((d) => d.type === 'tv.notice')
			.at(-1)?.notices as { key: string }[] | undefined;
	phone.ws.send(JSON.stringify({ t: 'cmd', opId: 'skip-5359', op: { op: 'play.skip', turnId: ids[0] } }));
	const ack = () => phone.frames.find((f) => f.t === 'ack' && (f as { opId?: string }).opId === 'skip-5359');
	expect(await until(() => !!ack())).toBe(true);
	expect(await until(() => !!lastNotices()?.some((n) => n.key === 'notice.skip'))).toBe(true);
	const undo = (ack() as { undo?: unknown }).undo;
	phone.ws.send(JSON.stringify({ t: 'cmd', opId: 'undo-5359', op: { op: 'line.undo', undo } }));
	expect(await until(() => deps.state.playback.currentEntryId === ids[0])).toBe(true);
	expect(await until(() => !lastNotices()?.some((n) => n.key === 'notice.skip'))).toBe(true);
	tv.ws.close();
});

test('#5769: "pressed play" is about the song that ended, so the next turn starts without it', async () => {
	const phone = await connect('as=ana');
	const tv = await connect('role=tv');
	await Bun.sleep(50);
	const deps = room.depsFor(phoneSide!);
	const { ids } = songOneWithAPick(app.singers.create('Bo', 2, app.now(), app.activeRoomId).id);
	// Past its intro: a resume inside one plays nothing and says nothing (#4641).
	deps.state.setPlayback({
		introUntil: null,
		isPlaying: true,
		startedId: ids[0],
		startedAt: app.now(),
		positionSec: 5
	});
	const lastNotices = () =>
		deltas(tv.frames)
			.filter((d) => d.type === 'tv.notice')
			.at(-1)?.notices as { key: string }[] | undefined;
	const send = (opId: string, op: Record<string, unknown>) => phone.ws.send(JSON.stringify({ t: 'cmd', opId, op }));
	const acked = (opId: string) => () =>
		phone.frames.some((f) => f.t === 'ack' && (f as { opId?: string }).opId === opId);
	send('pause-5769', { op: 'play.pause' });
	expect(await until(acked('pause-5769'))).toBe(true);
	send('play-5769', { op: 'play.resume' });
	expect(await until(acked('play-5769'))).toBe(true);
	expect(await until(() => !!lastNotices()?.some((n) => n.key === 'notice.play'))).toBe(true);
	send('skip-5769', { op: 'play.skip', turnId: ids[0] });
	expect(await until(() => deps.state.playback.currentEntryId !== ids[0])).toBe(true);
	expect(await until(() => !lastNotices()?.some((n) => n.key === 'notice.play'))).toBe(true);
	expect(lastNotices()?.some((n) => n.key === 'notice.skip')).toBe(true);
	tv.ws.close();
});

test('#5803: "paused" is about the song that ended too, so a skip while paused leaves no pause notice', async () => {
	const phone = await connect('as=ana');
	const tv = await connect('role=tv');
	await Bun.sleep(50);
	const deps = room.depsFor(phoneSide!);
	const { ids } = songOneWithAPick(app.singers.create('Bo', 2, app.now(), app.activeRoomId).id);
	deps.state.setPlayback({
		introUntil: null,
		isPlaying: true,
		startedId: ids[0],
		startedAt: app.now(),
		positionSec: 5
	});
	const lastNotices = () =>
		deltas(tv.frames)
			.filter((d) => d.type === 'tv.notice')
			.at(-1)?.notices as { key: string }[] | undefined;
	const send = (opId: string, op: Record<string, unknown>) => phone.ws.send(JSON.stringify({ t: 'cmd', opId, op }));
	send('pause-5803', { op: 'play.pause' });
	expect(await until(() => !!lastNotices()?.some((n) => n.key === 'notice.pause'))).toBe(true);
	send('skip-5803', { op: 'play.skip', turnId: ids[0] });
	expect(await until(() => deps.state.playback.currentEntryId !== ids[0])).toBe(true);
	expect(await until(() => !lastNotices()?.some((n) => n.key === 'notice.pause'))).toBe(true);
	expect(lastNotices()?.some((n) => n.key === 'notice.skip')).toBe(true);
	tv.ws.close();
});

test('#5676: an intro or solo skip taken back by its Undo takes "X skipped the solo" off the TV with it', async () => {
	const phone = await connect('as=ana');
	const tv = await connect('role=tv');
	await Bun.sleep(50);
	const deps = room.depsFor(phoneSide!);
	const { ids } = songOneWithAPick(app.singers.create('Bo', 2, app.now(), app.activeRoomId).id);
	// Song 1 has timed lyrics with a 14 s solo before its third line (50 s to 64 s); the room reads them on stage.
	const on = deps.state.entries.find((e) => e.id === ids[0])!;
	const song = { ...media(on.mediaId), durationSec: 120, lyricsRef: `derived/lyrics/${on.mediaId}.json` };
	deps.mediaById.set(song.id, song);
	app.mediaById.set(song.id, song);
	const line = (start: number, end: number) => ({ start, end, text: 'la', words: [{ word: 'la', start, end }] });
	const doc = { lines: [line(30, 40), line(44, 50), line(64, 70), line(79, 100)] };
	const get = app.mediaStore.get;
	app.mediaStore.get = async () => new Response(JSON.stringify(doc)).body;
	try {
		// Paused mid-solo, so the playhead holds still.
		deps.state.setPlayback({ introUntil: null, isPlaying: false, startedId: ids[0], positionSec: 52 });
		room.broadcast(null);
		await Bun.sleep(50);
		const lastNotices = () =>
			deltas(tv.frames)
				.filter((d) => d.type === 'tv.notice')
				.at(-1)?.notices as { key: string }[] | undefined;
		const send = (opId: string, op: Record<string, unknown>) => phone.ws.send(JSON.stringify({ t: 'cmd', opId, op }));
		const acked = (opId: string) => () =>
			phone.frames.some((f) => f.t === 'ack' && (f as { opId?: string }).opId === opId);
		send('solo-5676', { op: 'play.seek', turnId: ids[0], toSec: 0, fromGap: 2 });
		expect(await until(acked('solo-5676'))).toBe(true);
		expect(deps.state.playback.positionSec).toBe(60);
		expect(await until(() => !!lastNotices()?.some((n) => n.key === 'notice.skipGap'))).toBe(true);
		send('undo-5676', { op: 'play.seek', turnId: ids[0], toSec: 52, fromGap: 2, undo: true });
		expect(await until(acked('undo-5676'))).toBe(true);
		expect(deps.state.playback.positionSec).toBe(52);
		expect(await until(() => !lastNotices()?.some((n) => n.key === 'notice.skipGap'))).toBe(true);
	} finally {
		app.mediaStore.get = get;
		phone.ws.close();
		tv.ws.close();
	}
});

test('a phase picked mid-song: the TV gets the new data-phase and its notice as song 1 ends, and no card', async () => {
	const tv = await connect('role=tv');
	await Bun.sleep(50);
	const deps = room.depsFor(phoneSide!);
	// A phase that features its crate (D-09) still features it; the TV shows no card for it (#6052).
	const peek = app.phases.view().phase === 'late' ? 'peak' : 'late';
	const crate = app.crates.create(app.activeRoomId, 'Belters', peek, ana.id, app.now());
	// A crate the phase features needs ready songs in it (`featurable`).
	for (const id of ['c1', 'c2', 'c3', 'c4', 'c5']) {
		app.mediaById.set(id, media(id));
		app.media.upsert(media(id));
		app.crates.addItem(crate.id, id, app.now());
	}
	const { to, ids } = songOneWithAPick();
	expect(to).toBe(peek);
	const from = tv.frames.length;
	handleTelemetry({ entryId: ids[0], positionSec: 100, ended: true }, deps);
	const after = () => deltas(tv.frames.slice(from));
	// The room's phase (the TV's `data-phase`) moved in the hand-off, and song 2 starts in it.
	expect(await until(() => after().some((d) => JSON.stringify(d).includes(`"phase":"${to}"`)))).toBe(true);
	expect(deps.state.playback.currentEntryId).toBe(ids[1]);
	expect(app.rooms.featured(app.activeRoomId).crateId).toBe(crate.id);
	// #5361 (5): the held pick names its picker as it lands, as a switch between songs does.
	const named = (d: D) =>
		d.type === 'tv.notice' && (d.notices as { key: string }[]).some((n) => n.key === 'notice.phase');
	expect(await until(() => after().some(named))).toBe(true);
	const scenes = after()
		.filter((d) => d.type === 'tv.scene')
		.map((d) => d.scene);
	expect(scenes).not.toContain('phase');
	expect(scenes).not.toContain('featured');
	tv.ws.close();
});
