// ENC-API-141 (03 D-41): over the real room, TV and phone channels, the room's screens ride in the phone's snapshot and
// in `room.patch { screens }` (no polling). A removed screen stays removed across a reconnect until a restore, and a
// copy's drift reaches the phones only when its card changes.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import type { ClientEvent } from '$lib/contract';
import type { Screen } from '$lib/contract/screens';
import type { RoomSnapshot, TvSnapshot } from '$lib/contract/state';
import { socketSingerId, type SocketData, type Ws } from '$lib/server/ws/socket-data';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-141-'));
process.env.DATA_DIR = dataDir;

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { createPhoneChannel } = await import('$lib/server/ws/phone');

type Frame = { t?: string; d?: { type: string; patch?: { screens?: Screen[] } }[]; room?: unknown } & Record<
	string,
	unknown
>;
interface Client {
	ws: WebSocket;
	frames: Frame[];
}

const app = getApp();
const maya = app.singers.create('Maya', 1, app.now(), app.activeRoomId);
let server: Server<SocketData>;
let phone: Client;

function serve() {
	const tvc = createTvChannel(app, { shutOutAfterMs: 50 });
	const room = createRoomChannel(app, tvc);
	const phones = createPhoneChannel(app, room);
	const s = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const url = new URL(req.url);
			const tv = url.searchParams.get('tv');
			const role = tv ? 'tv' : 'phone';
			const data: SocketData = {
				role,
				roomId: app.activeRoomId,
				...(tv
					? { tvId: tv, joinOrigin: url.origin }
					: { singerId: socketSingerId(role, maya.id), sessionToken: maya.sessionToken })
			};
			return srv.upgrade(req, { data }) ? undefined : new Response('no upgrade', { status: 400 });
		},
		websocket: {
			open(ws: Ws) {
				room.open(ws);
				if (tvc.refuseAtOpen(ws)) return;
				room.join(ws);
				tvc.open(ws);
				room.present(ws);
			},
			message(ws: Ws, raw) {
				const decoded: unknown = JSON.parse(String(raw));
				const deps = room.depsFor(ws);
				tvc.heard(ws);
				if (room.envelope(ws, decoded, deps) || decoded === null || typeof decoded !== 'object') return;
				if (!tvc.message(ws, decoded as ClientEvent, deps)) phones.message(ws, decoded as ClientEvent, deps);
			},
			close(ws: Ws) {
				tvc.close(ws);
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

/** The screens the phone holds now: its snapshot's, with every `room.patch { screens }` since applied. */
function screensOf(c: Client): Screen[] {
	let screens = (c.frames.find((f) => f.t === 'snapshot')!.room as RoomSnapshot).room.screens;
	for (const f of c.frames.filter((x) => x.t === 'delta'))
		for (const d of f.d ?? []) if (d.type === 'room.patch' && d.patch?.screens) screens = d.patch.screens;
	return screens;
}
const rowOf = (c: Client, id: string) => screensOf(c).find((s) => s.id === id);
const patches = (c: Client) =>
	c.frames.flatMap((f) => f.d ?? []).filter((d) => d.type === 'room.patch' && d.patch?.screens).length;

beforeAll(async () => {
	// The app is one per process, so an earlier file's TV can still hold the stored seat: start with it free.
	app.rooms.setTvSeat(app.activeRoomId, null);
	server = serve();
	phone = await connect('as=maya');
});

afterAll(() => {
	phone?.ws.close();
	void server?.stop(true);
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

describe("the room's screens on the phone socket (D-41)", () => {
	test('a screen that joins reaches the phone as room.patch { screens }, and the first holds the seat', async () => {
		const tv = await connect('tv=tvMain');
		await until(() => rowOf(phone, 'tvMain')?.status === 'ok');
		expect(rowOf(phone, 'tvMain')).toMatchObject({ main: true, shows: 'all', sync: 'ok', name: null });
		const copy = await connect('tv=tvKitchen');
		await until(() => rowOf(phone, 'tvKitchen')?.status === 'ok');
		expect(screensOf(phone).map((s) => s.id)).toEqual(['tvMain', 'tvKitchen']);
		copy.ws.close();
		tv.ws.close();
		await until(() => rowOf(phone, 'tvKitchen')?.status === 'reconnecting');
		// With nobody holding the seat, the room's TV is still the main row (C-08 keeps its card and Reload), and the
		// copy is not.
		await until(() => rowOf(phone, 'tvMain')?.status === 'reconnecting');
		expect(rowOf(phone, 'tvMain')!.main).toBe(true);
		expect(rowOf(phone, 'tvKitchen')!.main).toBe(false);
	});

	test('a removed screen stays removed across a reconnect, naming who, until a restore', async () => {
		const copy = await connect('tv=tvHall');
		await until(() => rowOf(phone, 'tvHall')?.status === 'ok');
		expect(app.screens!.remove('tvHall', { singerId: maya.id })).toBe('ok');
		await until(() => rowOf(phone, 'tvHall')?.status === 'removed');
		expect(rowOf(phone, 'tvHall')!.removedBy).toEqual({ singerId: maya.id });
		copy.ws.close();
		await Bun.sleep(100);
		const back = await connect('tv=tvHall');
		await until(() => back.frames.filter((f) => f.t === 'snapshot').length === 2);
		const told = back.frames.findLast((f) => f.t === 'snapshot')!.room as TvSnapshot;
		expect(told.screen).toMatchObject({ id: 'tvHall', status: 'removed', removedBy: { singerId: maya.id } });
		expect(rowOf(phone, 'tvHall')!.status).toBe('removed');
		expect(app.screens!.restore('tvHall')).toBe('ok');
		await until(() => rowOf(phone, 'tvHall')?.status === 'ok');
		expect(app.screens!.restore('tvHall')).toBe('not-removed');
		back.ws.close();
	});

	// DL-BLD-65: a tap takes the seat only with `screens` and `skip` open and anyone allowed to skip; otherwise the tab
	// stays a copy that can end nothing. (A stand-in now comes only from the seat's grace running out; `release` on one
	// is tv-seat.test's, and its place after the Undo window is pinned in tv-screens.test.)
	test('a tap on a /tv under a lock, or with only the singer able to skip, takes nothing; open, it takes the seat', async () => {
		const room = app.activeRoomId;
		const seat = (c: Client) => c.frames.filter((f) => f.type === 'tv:seat').at(-1)?.mine;
		const tab = await connect('tv=tvTab');
		await Bun.sleep(100);
		const before = seat(tab);

		app.rooms.takeHost(room, maya.id, app.now());
		app.rooms.setHostLocks(room, ['screens']);
		tab.ws.send(JSON.stringify({ type: 'tv:claim' }));
		await Bun.sleep(200);
		expect(seat(tab), 'screens locked: the tap moves nothing').toBe(before);
		app.rooms.setHostLocks(room, ['skip']);
		tab.ws.send(JSON.stringify({ type: 'tv:claim' }));
		await Bun.sleep(200);
		expect(seat(tab), 'skip locked: the tap moves nothing').toBe(before);
		app.rooms.releaseHost(room);

		const was = app.settings.getRoom(room).whoCanSkip;
		app.settings.setRoom({ whoCanSkip: 'singer' }, room);
		tab.ws.send(JSON.stringify({ type: 'tv:claim' }));
		await Bun.sleep(200);
		expect(seat(tab), 'only the singer may skip: the tap moves nothing').toBe(before);
		app.settings.setRoom({ whoCanSkip: was }, room);

		tab.ws.send(JSON.stringify({ type: 'tv:claim' }));
		await until(() => seat(tab) === true);
		tab.ws.close();
	});

	// The old /tv hides "Make this the TV" while a tap would be refused: `tv:tap` on connect, and again when it moves.
	test('tv:tap tells a screen whether its tap would take the seat, on connect and when a lock moves it', async () => {
		const room = app.activeRoomId;
		const taps = (c: Client) => c.frames.filter((f) => f.type === 'tv:tap').map((f) => f.canTap);
		const tab = await connect('tv=tvTap');
		expect(taps(tab)).toEqual([true]);
		app.rooms.takeHost(room, maya.id, app.now());
		app.rooms.setHostLocks(room, ['skip']);
		app.roomChanged!();
		await until(() => taps(tab).length === 2);
		expect(taps(tab)).toEqual([true, false]);
		// A broadcast that changes nothing tells nothing.
		app.roomChanged!();
		await Bun.sleep(100);
		expect(taps(tab)).toEqual([true, false]);
		const late = await connect('tv=tvTapLate');
		expect(taps(late)).toEqual([false]);
		app.rooms.releaseHost(room);
		app.roomChanged!();
		await until(() => taps(tab).length === 3 && taps(late).length === 2);
		expect([taps(tab).at(-1), taps(late).at(-1)]).toEqual([true, true]);
		tab.ws.close();
		late.ws.close();
	});

	// The #2596 review: a change with no broadcast yet (a quiet host's `opensAt`, a lock written straight to the
	// rooms table), then a new screen: the open screens still hear it at the next broadcast.
	test('a screen connecting after an unannounced change does not swallow it for the screens already open', async () => {
		const room = app.activeRoomId;
		const taps = (c: Client) => c.frames.filter((f) => f.type === 'tv:tap').map((f) => f.canTap);
		const open = await connect('tv=tvOpen');
		expect(taps(open)).toEqual([true]);
		app.rooms.takeHost(room, maya.id, app.now());
		app.rooms.setHostLocks(room, ['skip']);
		// Its own connect broadcasts; with the room's answer overwritten, that broadcast would tell the open one nothing.
		const late = await connect('tv=tvAfter');
		expect(taps(late).at(-1)).toBe(false);
		app.roomChanged!();
		await until(() => taps(open).length === 2);
		expect(taps(open)).toEqual([true, false]);
		app.rooms.releaseHost(room);
		app.roomChanged!();
		await until(() => taps(open).length === 3);
		open.ws.close();
		late.ws.close();
	});

	test("a copy's drift reaches the phone only when its card changes", async () => {
		const tv = await connect('tv=tvMain');
		const copy = await connect('tv=tvDen');
		await until(() => rowOf(phone, 'tvDen')?.status === 'ok' && rowOf(phone, 'tvMain')?.status === 'ok');
		await Bun.sleep(300);
		const before = patches(phone);
		copy.ws.send(JSON.stringify({ type: 'tv:drift', ms: 100 }));
		copy.ws.send(JSON.stringify({ type: 'tv:drift', ms: 120 }));
		await Bun.sleep(400);
		expect(patches(phone), 'both inside ok: no patch').toBe(before);
		copy.ws.send(JSON.stringify({ type: 'tv:drift', ms: -1_260 }));
		await until(() => rowOf(phone, 'tvDen')?.sync === 'behind');
		expect(rowOf(phone, 'tvDen')!.behindSec).toBe(1.3);
		expect(app.screens!.resync('tvDen')).toBe('ok');
		await until(() => rowOf(phone, 'tvDen')?.sync === 'syncing');
		copy.ws.close();
		tv.ws.close();
	});
});
