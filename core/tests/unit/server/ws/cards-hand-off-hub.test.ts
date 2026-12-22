// #5264 (T-09 §1, T-10 §1, DL-BLD-104), on the real room and TV channels over a loopback Bun server: a phase picked
// mid-song with turns queued switches as song 1 ends, the TV gets T-09 and the new phase before song 2's intro, and
// song 2 starts at the card's end, with a TV or none. One card per gap: the phase's crate waits for the next gap.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { unstartParty } from '$lib/server/db/test-db';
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
const { TV_TIMINGS } = await import('$lib/server/tv/tv-snapshot');

type D = { type: string; scene?: string; [k: string]: unknown };
type Frame = { t?: string; d?: D[] };

const app = getApp();
// Past H-03's Start the party: the hold before it is always on (CLN-001).
app.rooms.start(app.activeRoomId, app.now());
// Short cards, so the gap is measured in ms; the hub's TvHolds reads these as each card shows.
const timings = { phaseMs: TV_TIMINGS.phaseMs, featuredMs: TV_TIMINGS.featuredMs, soFarMs: TV_TIMINGS.soFarMs };
TV_TIMINGS.phaseMs = 400;
TV_TIMINGS.featuredMs = 600;
TV_TIMINGS.soFarMs = 600;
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
function songOneWithAPick(first = ana.id): { to: Phase; ids: string[] } {
	const deps = room.depsFor(phoneSide!);
	app.outbox.tvHoldsClear();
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
			singerId: i === 0 ? first : ana.id,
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
	Object.assign(TV_TIMINGS, timings);
	for (const ws of sockets) ws.close();
	void server?.stop(true);
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

test('with no TV, the card still ends on core clock and song 2 starts: the room never stalls', async () => {
	await connect('as=ana');
	await Bun.sleep(50);
	const deps = room.depsFor(phoneSide!);
	const { to, ids } = songOneWithAPick();
	const endedAt = Date.now();
	handleTelemetry({ entryId: ids[0], positionSec: 100, ended: true }, deps);
	expect(app.phases.view().phase).toBe(to);
	expect(deps.state.playback.currentEntryId).toBeNull();
	expect(app.outbox.tvCardsDue()).toBe(true);
	expect(await until(() => deps.state.playback.currentEntryId === ids[1])).toBe(true);
	expect(Date.now() - endedAt).toBeGreaterThanOrEqual(TV_TIMINGS.phaseMs - 20);
	expect(app.outbox.tvCardsDue()).toBe(false);
});

test('#5351: a second pick (or an Undo) inside T-09 shows the way back, and song 2 still starts on its own', async () => {
	await connect('as=ana');
	await Bun.sleep(50);
	const deps = room.depsFor(phoneSide!);
	const { to, ids } = songOneWithAPick();
	handleTelemetry({ entryId: ids[0], positionSec: 100, ended: true }, deps);
	expect(app.outbox.tvCardsDue()).toBe(true);
	const back: Phase = to === 'late' ? 'peak' : 'late';
	app.outbox.phaseChanged(app.phases.pick(back, { singerId: ana.id }), { singerId: ana.id });
	expect(app.phases.view().phase).toBe(back);
	expect(app.outbox.tvCardsDue()).toBe(true);
	expect(await until(() => deps.state.playback.currentEntryId === ids[1])).toBe(true);
});

test('#5359: a skip taken back by its Undo takes its Skipped notice off the TV with it', async () => {
	const phone = await connect('as=ana');
	const tv = await connect('role=tv');
	await Bun.sleep(50);
	const deps = room.depsFor(phoneSide!);
	// Someone else's song: skipping your own has no Undo (#4639).
	const { ids } = songOneWithAPick(app.singers.create('Bo', 2, app.now(), app.activeRoomId).id);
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

test('a phase picked mid-song: the TV gets T-09 and the new data-phase as song 1 ends, before song 2', async () => {
	const tv = await connect('role=tv');
	await Bun.sleep(50);
	const deps = room.depsFor(phoneSide!);
	// Core's clock stands still until the test moves it, so the card ends when the test says, not when a real timer
	// gets round to it on a busy runner (#5475).
	const real = app.now;
	let clock = Date.now();
	app.now = () => clock;
	try {
		const { to, ids } = songOneWithAPick();
		const from = tv.frames.length;
		handleTelemetry({ entryId: ids[0], positionSec: 100, ended: true }, deps);
		const after = () => deltas(tv.frames.slice(from));
		expect(await until(() => after().some((d) => d.type === 'tv.scene' && d.scene === 'phase'))).toBe(true);
		// The room's phase (the TV's `data-phase`) moved in the same hand-off; song 2 has not started.
		expect(after().some((d) => d.type !== 'tv.scene' && JSON.stringify(d).includes(`"phase":"${to}"`))).toBe(true);
		// #5361 (5): the held pick names its picker as it lands, as a switch between songs does.
		const named = (d: D) =>
			d.type === 'tv.notice' && (d.notices as { key: string }[]).some((n) => n.key === 'notice.phase');
		expect(after().some(named)).toBe(true);
		expect(deps.state.playback.currentEntryId).toBeNull();
		// The card's end, and a broadcast gets there before the card's own timer: song 2 still starts. That broadcast
		// used to run the card out and take its timer with it, so the room stalled (#5475).
		clock += TV_TIMINGS.phaseMs + 1;
		room.broadcast(null);
		expect(await until(() => deps.state.playback.currentEntryId === ids[1])).toBe(true);
	} finally {
		app.now = real;
	}
	tv.ws.close();
});

test('one card per gap: a phase that features its crate shows T-09 only, and song 2 starts after phaseMs', async () => {
	const tv = await connect('role=tv');
	await Bun.sleep(50);
	const deps = room.depsFor(phoneSide!);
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
	const endedAt = Date.now();
	handleTelemetry({ entryId: ids[0], positionSec: 100, ended: true }, deps);
	expect(await until(() => deps.state.playback.currentEntryId === ids[1])).toBe(true);
	const gap = Date.now() - endedAt;
	expect(gap).toBeGreaterThanOrEqual(TV_TIMINGS.phaseMs - 20);
	// No upper wall-clock bound: a loaded runner lands late (#6064). One card per gap is the scenes below.
	const shown = deltas(tv.frames.slice(from))
		.filter((d) => d.type === 'tv.scene')
		.map((d) => d.scene);
	expect(shown).toContain('phase');
	expect(shown).not.toContain('featured');
	// Song 2 ends: the next gap is T-10's.
	const next = tv.frames.length;
	handleTelemetry({ entryId: ids[1], positionSec: 100, ended: true }, deps);
	const scenes = () =>
		deltas(tv.frames.slice(next))
			.filter((d) => d.type === 'tv.scene')
			.map((d) => d.scene);
	expect(await until(() => scenes().includes('featured'))).toBe(true);
	expect(deps.state.playback.currentEntryId).toBeNull();
	expect(await until(() => deps.state.playback.currentEntryId === ids[2])).toBe(true);
});

test('the #5305 review nit: with the stage held before Start the party, two cards run back to back', async () => {
	await connect('as=ana');
	await Bun.sleep(50);
	const deps = room.depsFor(phoneSide!);
	const { ids } = songOneWithAPick();
	handleTelemetry({ entryId: ids[0], positionSec: 100, ended: true }, deps);
	// T-09 on show for the gap, turns in line; then the party is held (as before Start) and T-11 is asked.
	expect(app.outbox.tvCardsDue()).toBe(true);
	unstartParty(app.db, app.activeRoomId);
	try {
		app.outbox.tvHold({ kind: 'so-far' });
		room.broadcast(null);
		// T-09's end: no turn would start, so T-11 shows next rather than waiting for a song.
		await Bun.sleep(TV_TIMINGS.phaseMs + 100);
		expect(deps.state.playback.currentEntryId).toBeNull();
		expect(app.outbox.tvCardsDue()).toBe(true);
	} finally {
		app.rooms.start(app.activeRoomId, app.now());
	}
});
