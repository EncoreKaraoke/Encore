// ENC-API-061 (03 D-21, TV-44, R4C-17): the TV channel on the real room, TV and phone channels over a loopback Bun
// server. A TV hears `tv.*` deltas, never the phones' rows; a notice is held so a reload shows it again; and a seated
// TV gone for 6 s reads `tv.status: reconnecting` on the phones.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import type { ClientEvent } from '$lib/contract';
import type { TvSnapshot } from '$lib/contract/state';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-061-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { createPhoneChannel } = await import('$lib/server/ws/phone');

type Frame = { t?: string; d?: { type: string; [k: string]: unknown }[]; room?: unknown } & Record<string, unknown>;
interface Client {
	ws: WebSocket;
	frames: Frame[];
}

const app = getApp();
let server: Server<SocketData>;
let phone: Client;

// The channel's timers wait for `advance`, which moves the room's clock on and runs what came due, so the 5 s gone
// window takes no real time (#4093).
const timers: { at: number; run: () => void }[] = [];
const realNow = app.now;
function advance(ms: number) {
	const at = app.now() + ms;
	app.now = () => at;
	for (const t of timers.filter((t) => t.at <= at)) {
		timers.splice(timers.indexOf(t), 1);
		t.run();
	}
}

function serve() {
	const tv = createTvChannel(app, { schedule: (ms, run) => void timers.push({ at: app.now() + ms, run }) });
	const room = createRoomChannel(app, tv);
	const phones = createPhoneChannel(app, room);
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
				if (!tv.message(ws, decoded as ClientEvent, deps)) phones.message(ws, decoded as ClientEvent, deps);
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
	const client: Client = { ws, frames: [] };
	ws.onmessage = (m) => client.frames.push(JSON.parse(String(m.data)) as Frame);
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

const deltas = (c: Client) => c.frames.filter((f) => f.t === 'delta').flatMap((f) => f.d ?? []);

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

// `advance` freezes the room's clock: each test ends back on the real one.
afterEach(() => {
	app.now = realNow;
});

describe('the TV channel (D-21)', () => {
	test('a TV hears tv.* deltas only; a TV reload mid-notice shows the same notice with its remaining time', async () => {
		const tv = await connect('role=tv&tv=tvA');
		app.roomChanged?.({ key: 'notice.host', by: { singerId: 's1' }, at: new Date(app.now()).toISOString() });
		await until(() => deltas(tv).some((d) => d.type === 'tv.notice'));
		expect(
			deltas(tv).every((d) => d.type.startsWith('tv.')),
			'no phone rows on the TV'
		).toBe(true);
		const held = deltas(tv).find((d) => d.type === 'tv.notice')!.notices as TvSnapshot['notices'];
		expect(held.map((n) => n.key)).toEqual(['notice.host']);
		// The phone still hears it as an event, and the TV does not hear it twice.
		await until(() => phone.frames.some((f) => f.t === 'event'));
		expect(tv.frames.some((f) => f.t === 'event')).toBe(false);

		tv.ws.close();
		await Bun.sleep(200);
		const reloaded = await connect('role=tv&tv=tvA');
		const snap = reloaded.frames.find((f) => f.t === 'snapshot')!.room as TvSnapshot;
		expect(snap.notices).toEqual(held);
		const left = Date.parse(snap.notices[0]!.expiresAt) - Date.now();
		expect(left).toBeGreaterThan(0);
		expect(left).toBeLessThan(5_000);
		reloaded.ws.close();
	});

	test('dropping the TV socket for 6 s sends tv.status: reconnecting to phones', async () => {
		const tv = await connect('role=tv&tv=tvA');
		await Bun.sleep(100);
		const from = phone.frames.length;
		const closed = timers.length;
		tv.ws.close();
		await until(() => timers.length > closed);
		advance(3_000);
		await Bun.sleep(100);
		const early = phone.frames.slice(from).flatMap((f) => f.d ?? []);
		expect(
			early.some((d) => d.type === 'tv.status'),
			'not inside the 5 s'
		).toBe(false);
		advance(3_000);
		const status = () =>
			phone.frames
				.slice(from)
				.flatMap((f) => f.d ?? [])
				.filter((d) => d.type === 'tv.status');
		await until(() => status().length > 0);
		expect(status().map((d) => d.status)).toEqual(['reconnecting']);
	});
});
