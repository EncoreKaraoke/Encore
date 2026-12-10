// #4611 (03 D-21): a TV whose link drops without a close (Wi-Fi gone, a cable pulled) is noticed. The TV channel pings
// each TV socket every TV_PING_MS, and drops one silent for TV_SILENT_MS, so the seat's gone windows run and phones
// read `tv.status: reconnecting`. Over a loopback Bun server: a socket whose pongs core never hears stands in for the
// dead link, and one whose pongs it hears stays.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import type { ClientEvent } from '$lib/contract';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-4611-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel, TV_PING_MS, TV_SILENT_MS } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { TV_RECONNECTING_MS } = await import('$lib/server/rooms/tv-seat');

type Frame = { t?: string; d?: { type: string; [k: string]: unknown }[] } & Record<string, unknown>;
interface Client {
	ws: WebSocket;
	frames: Frame[];
	closed: boolean;
}

const app = getApp();
let server: Server<SocketData>;
let phone: Client;
/** Whether core hears the TVs' pongs. Off, a TV is a link that went quiet with its socket still open. */
let hearPongs = true;
let pongs = 0;

// The channel's timers wait for `advance`, which moves the room's clock on and runs what came due (as tv-feed.test.ts).
const timers: { at: number; run: () => void }[] = [];
const realNow = app.now;
function advance(ms: number) {
	const at = app.now() + ms;
	app.now = () => at;
	for (const t of timers.filter((t) => t.at <= at).sort((a, b) => a.at - b.at)) {
		timers.splice(timers.indexOf(t), 1);
		t.run();
	}
}

function serve() {
	const tv = createTvChannel(app, { schedule: (ms, run) => void timers.push({ at: app.now() + ms, run }) });
	const room = createRoomChannel(app, tv);
	const ana = app.singers.create('Ana', 1, app.now(), app.activeRoomId);
	const s = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const url = new URL(req.url);
			const role = url.searchParams.get('role') ?? 'phone';
			const data: SocketData = {
				role,
				roomId: app.activeRoomId,
				...(role === 'tv'
					? { tvId: url.searchParams.get('tv') ?? undefined, joinOrigin: url.origin }
					: { singerId: ana.id, sessionToken: ana.sessionToken })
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
			pong(ws: Ws) {
				pongs++;
				if (hearPongs) tv.ponged(ws);
			},
			close(ws: Ws) {
				tv.close(ws);
				room.close(ws);
			}
		}
	});
	room.bind(s);
	return s;
}

async function connect(query: string): Promise<Client> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?${query}`);
	const client: Client = { ws, frames: [], closed: false };
	ws.onmessage = (m) => client.frames.push(JSON.parse(String(m.data)) as Frame);
	ws.onclose = () => (client.closed = true);
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error(`socket ${query} did not open`));
	});
	ws.send(JSON.stringify({ t: 'hello' }));
	await until(() => client.frames.some((f) => f.t === 'snapshot'));
	return client;
}

async function until(ok: () => boolean, ms = 3_000): Promise<void> {
	const deadline = Date.now() + ms;
	while (!ok()) {
		if (Date.now() > deadline) throw new Error('timed out');
		await Bun.sleep(10);
	}
}

/** The phone's `tv.status` deltas since frame `from`. */
const statusSince = (from: number) =>
	phone.frames
		.slice(from)
		.flatMap((f) => f.d ?? [])
		.filter((d) => d.type === 'tv.status');

/** The TV seat as the phone last heard it: its snapshot's, then each `tv.status` delta. */
function phoneTvStatus(): unknown {
	let status: unknown;
	for (const f of phone.frames) {
		if (f.t === 'snapshot') status = (f.room as { tv?: { status?: unknown } } | undefined)?.tv?.status;
		for (const d of f.d ?? []) if (d.type === 'tv.status') status = d.status;
	}
	return status;
}

/** A TV just connected: wait until the phone has heard its seat is `ok`, so that status isn't counted later. */
const tvHeard = () => until(() => phoneTvStatus() === 'ok');

/** Moves the clock on one ping at a time, each tick's pong given time to land. */
async function pingFor(ms: number): Promise<void> {
	for (let left = ms; left > 0; left -= TV_PING_MS) {
		const before = pongs;
		advance(TV_PING_MS);
		await until(() => pongs > before, 1_000).catch(() => {});
	}
}

beforeAll(async () => {
	server = serve();
	phone = await connect('as=ana');
});

afterAll(() => {
	phone?.ws.close();
	void server?.stop(true);
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

afterEach(() => {
	app.now = realNow;
	hearPongs = true;
});

describe('a TV link gone without a close (#4611)', () => {
	test('a TV that answers its pings keeps its socket and the seat, however long it says nothing else', async () => {
		const tv = await connect('role=tv&tv=tvSeat');
		await tvHeard();
		const from = phone.frames.length;
		await pingFor(TV_SILENT_MS * 3);
		expect(pongs).toBeGreaterThan(0);
		expect(tv.closed).toBe(false);
		expect(statusSince(from)).toEqual([]);
		tv.ws.close();
		await until(() => tv.closed);
	});

	test('a TV silent for TV_SILENT_MS is dropped, and phones read reconnecting once the 5 s gone window runs', async () => {
		const tv = await connect('role=tv&tv=tvSeat');
		await tvHeard();
		const from = phone.frames.length;
		hearPongs = false;
		// One ping short of the bound: still the TV's socket.
		await pingFor(TV_SILENT_MS - TV_PING_MS);
		await Bun.sleep(50);
		expect(tv.closed).toBe(false);
		// The next ping finds it silent past the bound: core drops it, and the gone path starts as for a close.
		await pingFor(TV_PING_MS);
		await until(() => tv.closed);
		expect(statusSince(from).map((d) => d.status)).not.toContain('reconnecting');
		advance(TV_RECONNECTING_MS + 100);
		await until(() => statusSince(from).length > 0);
		expect(statusSince(from).map((d) => d.status)).toEqual(['reconnecting']);
	});
});
