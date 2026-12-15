// #2672 (D-21, D-22): on the real room and TV channels over a loopback Bun server, a phase step between songs sends
// the room's TV the `phase` scene, from the phase it showed, with its 8 s end. The queueing is tv/holds.test.ts.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE, type ClientEvent } from '$lib/contract';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-2672-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { TV_TIMINGS } = await import('$lib/server/tv/tv-snapshot');

type Frame = { t?: string; d?: { type: string; scene?: string; payload?: Record<string, unknown> }[] };

const app = getApp();
// Past H-03's Start the party: the hold before it is always on (CLN-001).
app.rooms.start(app.activeRoomId, app.now());
let server: Server<SocketData>;
const sockets: WebSocket[] = [];

function serve() {
	const tv = createTvChannel(app);
	const room = createRoomChannel(app, tv);
	const ana = app.singers.create('Ana', 1, app.now(), app.activeRoomId);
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

async function connect(query: string): Promise<Frame[]> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?${query}`);
	const frames: Frame[] = [];
	ws.onmessage = (m) => frames.push(JSON.parse(String(m.data)) as Frame);
	await new Promise<void>((resolve) => (ws.onopen = () => resolve()));
	ws.send(JSON.stringify({ t: 'hello' }));
	sockets.push(ws);
	return frames;
}

async function scenes(frames: Frame[], want: number): Promise<{ scene?: string; payload?: Record<string, unknown> }[]> {
	const deadline = Date.now() + 5_000;
	for (;;) {
		const seen = frames.flatMap((f) => (f.t === 'delta' ? (f.d ?? []) : [])).filter((d) => d.type === 'tv.scene');
		if (seen.length >= want || Date.now() > deadline) return seen;
		await Bun.sleep(10);
	}
}

beforeAll(() => void (server = serve()));
afterAll(() => {
	for (const ws of sockets) ws.close();
	void server?.stop(true);
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

test('a phase step between songs sends the TV the phase scene, from the phase it showed, for phaseMs', async () => {
	await connect('as=ana');
	const tv = await connect('role=tv');
	await Bun.sleep(100);
	const from = app.phases.view().phase;
	const to = from === 'late' ? 'peak' : 'late';
	const before = Date.now();
	app.outbox.phaseChanged({ changed: true, switched: to });
	const [card] = await scenes(tv, 1);
	expect(card?.scene).toBe('phase');
	expect(card?.payload).toMatchObject({ scene: 'phase', from, to });
	const endsAt = Date.parse(String(card?.payload?.endsAt));
	expect(endsAt - before).toBeGreaterThanOrEqual(TV_TIMINGS.phaseMs - 50);
	expect(endsAt - before).toBeLessThanOrEqual(TV_TIMINGS.phaseMs + 1_000);
});

test("#5265: a hand pick unfeatured while its T-10 shows ends the card, though the phase's crate takes the slot", async () => {
	const { featureByHand, setFeaturedSlot } = await import('$lib/server/crates/featured');
	const tv = await connect('role=tv');
	await Bun.sleep(100);
	app.outbox.tvHoldsClear();
	const room = app.activeRoomId;
	const maker = app.singers.create('Mo', 2, app.now(), room).id;
	const hand = app.crates.create(room, 'Belters', null, maker, app.now());
	const linked = app.crates.create(room, 'Warm-ups', app.phases.view().phase, maker, app.now());
	// T-10 shows a crate only with a ready song in it.
	app.mediaById.set('m-5265', {
		id: 'm-5265',
		source: 'youtube',
		sourceRef: 'x',
		title: 'Belter',
		durationSec: 200,
		stemStatus: 'ready',
		lyricsStatus: 'ready',
		instrumentalRef: 'derived/stems/m-5265-instrumental.flac',
		songProfile: EMPTY_SONG_PROFILE
	});
	app.media.upsert(app.mediaById.get('m-5265')!);
	for (const c of [hand, linked]) app.crates.addItem(c.id, 'm-5265', app.now());
	featureByHand(app, hand.id, maker);
	app.outbox.tvHold({ kind: 'featured' });
	app.outbox.roomChanged();
	const lastScene = async (want: string) => {
		const deadline = Date.now() + 2_000;
		while ((await scenes(tv, 0)).at(-1)?.scene !== want && Date.now() < deadline) await Bun.sleep(10);
		return (await scenes(tv, 0)).at(-1)?.scene;
	};
	expect(await lastScene('featured')).toBe('featured');
	// What `unfeatureHand` does when the phase has a crate guests can browse: that crate takes the slot.
	setFeaturedSlot(app, linked.id, null);
	app.outbox.roomChanged();
	expect(await lastScene('lobby')).toBe('lobby');
});
