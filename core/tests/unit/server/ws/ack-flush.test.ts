// A singer's own op is acked at once: the frame holding its deltas leaves the server in the same tick as the command,
// so a row they just moved does not stay locked for the 250 ms window (#2307). Every other phone still batches. The real room channel, served by Bun on a loopback port.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE, type Media } from '$lib/contract';
import type { Delta } from '$lib/contract/state';
import { COALESCE_MS } from '$lib/server/realtime/frame-coalescer';
import type { HubDeps } from '$lib/server/realtime/hub';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = { data: process.env.DATA_DIR };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-ack-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { handlePlayerCommand } = await import('$lib/server/realtime/player');

type Frame = { t?: string; opId?: string; rev?: number; d?: Delta[] };
interface Phone {
	client: WebSocket;
	frames: { at: number; f: Frame }[];
	server?: Ws;
	/** What the server's socket sent, stamped as it sent it. */
	sent: { at: number; f: Frame }[];
}

let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
let singers: Record<'ana' | 'ben', { id: string; sessionToken: string }>;
const phones: Partial<Record<'ana' | 'ben', Phone>> = {};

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

async function connect(who: 'ana' | 'ben'): Promise<Phone> {
	const p: Phone = { client: new WebSocket(`ws://127.0.0.1:${server.port}/ws?as=${who}`), frames: [], sent: [] };
	phones[who] = p;
	p.client.onmessage = (m) => p.frames.push({ at: performance.now(), f: JSON.parse(String(m.data)) as Frame });
	await new Promise<void>((resolve, reject) => {
		p.client.onopen = () => resolve();
		p.client.onerror = () => reject(new Error(`${who}'s socket did not open`));
	});
	p.client.send(JSON.stringify({ t: 'hello' }));
	return p;
}

beforeAll(async () => {
	const app = getApp();
	// As one-broadcast.test.ts (#5679): a boot pass ends in a `queue:sync` (Up for grabs after the library), which opens
	// Ben's window with nothing in it, so no frame `quiet` could see. Landing after a test's `play`, it took the add in
	// early; so the tests start after it. Watched from now, and again once bind() puts a new publish in.
	let bootSynced!: () => void;
	const booted = new Promise<void>((resolve) => (bootSynced = resolve));
	const watchPublish = () => {
		const publish = app.publish;
		app.publish = (e) => {
			if (e.type === 'queue:sync') bootSynced();
			publish(e);
		};
	};
	watchPublish();
	app.rooms.start(app.activeRoomId, app.now()); // past H-03's Start the party (CLN-001)
	const tv = createTvChannel(app);
	room = createRoomChannel(app, tv);
	singers = {
		ana: app.singers.create('Ana', 1, app.now(), app.activeRoomId),
		ben: app.singers.create('Ben', 2, app.now(), app.activeRoomId)
	};
	server = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const who = new URL(req.url).searchParams.get('as') as 'ana' | 'ben';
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
				const p = Object.values(phones).find((x) => x && !x.server);
				if (p) {
					p.server = ws;
					// Stamp every send on the server side: "within one tick" is judged where the frame leaves.
					const send = ws.send.bind(ws);
					ws.send = ((data: string) => (
						p.sent.push({ at: performance.now(), f: JSON.parse(data) as Frame }),
						send(data)
					)) as typeof ws.send;
				}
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
	watchPublish();
	await connect('ana');
	await connect('ben');
	await booted;
});

afterAll(() => {
	// The app is one per test process: leave its room as found, with nothing on stage, for the next file.
	const app = getApp();
	app.rooms.start(app.activeRoomId, app.now()); // past H-03's Start the party (CLN-001)
	app.state.hydrate([], null);
	app.state.setPlayback({ currentEntryId: null, isPlaying: false, positionSec: 0 });
	app.mediaById.delete('m1');
	for (const p of Object.values(phones)) p?.client.close();
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

/** The room channel's own state, emptied, with m1 in the catalogue: the deltas are diffed from it. */
function roomState() {
	const app = getApp();
	app.rooms.start(app.activeRoomId, app.now()); // past H-03's Start the party (CLN-001)
	app.mediaById.set('m1', media('m1'));
	app.media.upsert(app.mediaById.get('m1')!);
	app.state.hydrate([], null);
	app.state.setPlayback({ currentEntryId: null, isPlaying: false, positionSec: 0 });
	return app.state;
}

/** Until the phone's server socket has sent nothing for over a window: no window is open, so the next one opens with
 *  the command under test. A fixed sleep could end inside a window a late broadcast opened, and flush Ben's frame
 *  early on a busy host. */
async function quiet(p: Phone): Promise<void> {
	const deadline = Date.now() + 5_000;
	const last = () => p.sent.at(-1)?.at ?? 0;
	await Bun.sleep(COALESCE_MS + 50);
	while (performance.now() - last() <= COALESCE_MS + 50) {
		if (Date.now() > deadline) throw new Error('the socket never went quiet');
		await Bun.sleep(20);
	}
}

/** A delta frame holding a delta of this type (about this turn, when one is named). */
const holds = (f: Frame, type: Delta['type'], turnId?: string) =>
	f.t === 'delta' &&
	(f.d ?? []).some((x) => x.type === type && (!turnId || (x.type === 'turn.upsert' && x.turn.id === turnId)));

test('the sender’s ack leaves in the same tick as its command; the other phone still waits its window', async () => {
	const ana = phones.ana!;
	const ben = phones.ben!;
	// Ben's song already on stage, so Ana's add moves the line only: a stage change is a `playback` delta, which every
	// socket sends at once anyway.
	const state = roomState();
	state.hydrate(
		[{ id: 'e0', singerId: singers.ben.id, mediaId: 'm1', status: 'queued', rotationSeq: 0, addedAt: 0 }],
		null
	);
	const deps: HubDeps = {
		...room.depsFor(ana.server!),
		prepareAdd: undefined,
		onEntryAdded: undefined,
		recordAdd: undefined
	};
	handlePlayerCommand({ cmd: 'play' }, deps);
	expect(state.playback.currentEntryId).toBe('e0');
	await quiet(ben); // past any window the joins and the start opened
	// A boot pass's publish with nothing for Ben (the library's room sync, a job's status) still opens his window,
	// sending nothing `quiet` could see; close it, so the add opens one of its own.
	ben.server!.data.frames!.flush();
	const [anaSent, benSent] = [ana.sent.length, ben.sent.length];
	const t0 = performance.now();
	room.envelope(ana.server!, { t: 'cmd', opId: 'op-ana-1', op: { op: 'line.add', turnId: 'e1', songId: 'm1' } }, deps);
	// Synchronously, before any timer or microtask: Ana's frame with the add is already on her socket, and Ben's is not.
	const added = (x: { f: Frame }) => holds(x.f, 'turn.upsert', 'e1');
	expect(ana.sent.slice(anaSent).some(added)).toBe(true);
	expect(ben.sent.length).toBe(benSent);

	const deadline = Date.now() + 2_000;
	while (!ana.frames.some(added) || !ben.frames.some(added)) {
		if (Date.now() > deadline) throw new Error('both phones never heard the add');
		await Bun.sleep(5);
	}
	// Ben still batches: his server sent the add a whole window after the command (a timer never fires early; a
	// little slack for its rounding). Judged where the frame leaves, so a busy host's late delivery cannot fail it.
	const benAt = ben.sent.slice(benSent).find(added)!.at - t0;
	expect(benAt).toBeGreaterThanOrEqual(COALESCE_MS - 20);
});

test('D-01 cmd: the sender gets the delta frame, then the ack, in the same tick; the other phone gets nothing yet', async () => {
	const ana = phones.ana!;
	const ben = phones.ben!;
	// Ben sings; Ana, Ben and Ana's second wait. Ana moves her second to the front: a line change, no stage change.
	const state = roomState();
	const waiting = (id: string, who: 'ana' | 'ben', seq: number) => ({
		id,
		singerId: singers[who].id,
		mediaId: 'm1',
		status: 'queued' as const,
		rotationSeq: seq,
		addedAt: seq
	});
	state.hydrate(
		[waiting('d0', 'ben', 0), waiting('d1', 'ana', 1), waiting('d2', 'ben', 2), waiting('d3', 'ana', 3)],
		null
	);
	const deps: HubDeps = {
		...room.depsFor(ana.server!),
		prepareAdd: undefined,
		onEntryAdded: undefined,
		recordAdd: undefined
	};
	handlePlayerCommand({ cmd: 'play' }, deps);
	expect(state.playback.currentEntryId).toBe('d0');
	await quiet(ben); // past any window the start opened
	const [anaSent, benSent, anaSeen] = [ana.sent.length, ben.sent.length, ana.frames.length];
	room.envelope(
		ana.server!,
		{ t: 'cmd', opId: 'op-ana-move', op: { op: 'line.move', turnId: 'd3', toIndex: 0 } },
		deps
	);
	// Synchronously: Ana's frame and her ack have both left; Ben's frame still waits its window.
	expect(ana.sent.length - anaSent).toBeGreaterThanOrEqual(2);
	expect(ben.sent.length).toBe(benSent);

	const deadline = Date.now() + 2_000;
	const mine = () => ana.frames.slice(anaSeen).map((x) => x.f);
	while (!mine().some((f) => f.t === 'ack' && f.opId === 'op-ana-move')) {
		if (Date.now() > deadline) throw new Error('Ana never got her ack');
		await Bun.sleep(5);
	}
	const ack = mine().findIndex((f) => f.t === 'ack' && f.opId === 'op-ana-move');
	// The frame that holds the move (up to the ack's rev) lands before the ack unlocks the row.
	const delta = mine().findIndex((f) => f.rev === mine()[ack]!.rev && holds(f, 'line.order'));
	expect(delta).toBeGreaterThanOrEqual(0);
	expect(delta).toBeLessThan(ack);
});
