// ENC-API-147 (03 D-47): the TV feed additions on the real TV and room channels, over a loopback Bun server. A screen
// is told its whole state (`tv.status`); its `tv:audio` is guarded, recorded and, for the room's TV, mirrored into the
// T-07 scene; and a reload is sent at once, or queued once for a screen that is away and delivered at its next connect.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import type { ClientEvent } from '$lib/contract';
import type { TvSnapshot } from '$lib/contract/state';
import type { ServerFrame } from '$lib/contract/socket';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';
import { isReloadOrder, reloadFor } from '$lib/tv/reload-order';
import { isSeat, tvScreenIn } from '../../../playwright/world/frames';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-147-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { PENDING_RELOAD_MS } = await import('$lib/server/rooms/tv-screens');

type Frame = { t?: string; d?: { type: string; [k: string]: unknown }[]; room?: unknown; e?: unknown } & Record<
	string,
	unknown
>;
interface Client {
	ws: WebSocket;
	frames: Frame[];
}

const app = getApp();
let server: Server<SocketData>;

function serve() {
	const tv = createTvChannel(app, { shutOutAfterMs: 50 });
	const room = createRoomChannel(app, tv);
	const s = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const url = new URL(req.url);
			const data: SocketData = {
				role: 'tv',
				roomId: app.activeRoomId,
				tvId: url.searchParams.get('tv') ?? undefined,
				joinOrigin: url.origin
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

/** Whether the screen was last told it is the seat, as the new TV reads it. */
const seated = (c: Client) => isSeat(c.frames.map(tvScreenIn).findLast((s) => s !== undefined));

async function connect(tvId: string): Promise<Client> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?role=tv&tv=${tvId}`);
	const client: Client = { ws, frames: [] };
	ws.onmessage = (m) => client.frames.push(JSON.parse(String(m.data)) as Frame);
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error(`screen ${tvId} did not open`));
	});
	ws.send(JSON.stringify({ t: 'hello' }));
	await until(() => client.frames.some((f) => f.t === 'snapshot'));
	return client;
}

/** Polls `ok` (a 10 ms step) until it holds. */
async function until(ok: () => boolean, ms = 3_000): Promise<void> {
	const deadline = Date.now() + ms;
	while (!ok()) {
		if (Date.now() > deadline) throw new Error('timed out');
		await Bun.sleep(10);
	}
}

/** Closes the sockets and waits for each close to finish: the server's close frame comes back after its handler has run,
 *  so the next test starts on a channel that has seen them go (#5467: was a 100 ms sleep). */
async function bye(...clients: Client[]): Promise<void> {
	const closed = clients.map(
		({ ws }) =>
			new Promise<void>((resolve) => {
				if (ws.readyState === WebSocket.CLOSED) return resolve();
				ws.addEventListener('close', () => resolve(), { once: true });
				ws.close();
			})
	);
	await Promise.all(closed);
}

/** Every frame the server sent the socket before this, received: a `tv:ping` answered after them, on the same socket. */
async function settled(c: Client): Promise<void> {
	const t0 = Math.random();
	c.ws.send(JSON.stringify({ type: 'tv:ping', t0 }));
	await until(() => c.frames.some((f) => f.type === 'tv:pong' && f.t0 === t0));
}

const deltas = (c: Client) => c.frames.filter((f) => f.t === 'delta').flatMap((f) => f.d ?? []);
const snapshotOf = (c: Client) => c.frames.find((f) => f.t === 'snapshot')!.room as TvSnapshot;
const alex = { singerId: 'alex' };

beforeAll(() => {
	server = serve();
});

afterAll(() => {
	void server?.stop(true);
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

describe('the TV feed (D-47)', () => {
	test('the snapshot carries the whole screen state, the timings and the scene payload', async () => {
		const tv = await connect('tv147a');
		const snap = snapshotOf(tv);
		// `copy` depends on who holds the seat in the app this file shares with others; the next test reads it.
		expect(snap.screen).toEqual({
			id: 'tv147a',
			role: 'main',
			status: 'ok',
			name: null,
			limit: 4,
			audioBlocked: false,
			...(snap.screen.copy ? { copy: true } : {})
		});
		expect(snap.timings).toMatchObject({ noticeMs: 5000, featuredMs: 10000, soFarMs: 10000, phaseMs: 8000 });
		expect(snap.scenePayload.scene).toBe(snap.scene);
		await bye(tv);
	});

	test("tv:audio: the room's TV's blocked sound goes out whole as tv.status and as the T-07 scene; a bad one is refused", async () => {
		const tv = await connect('tv147b');
		// The room's TV: the first test's screen still holds the seat's reconnect window, so this one takes it.
		tv.ws.send(JSON.stringify({ type: 'tv:claim' }));
		await until(() => seated(tv));
		// The claim's own `tv.status` came first; the report's is the next one.
		const claimed = deltas(tv).filter((d) => d.type === 'tv.status').length;
		tv.ws.send(JSON.stringify({ type: 'tv:audio', blocked: true }));
		await until(() => deltas(tv).filter((d) => d.type === 'tv.status').length > claimed);
		const status = deltas(tv).findLast((d) => d.type === 'tv.status')!;
		expect(status.screen).toMatchObject({ id: 'tv147b', audioBlocked: true, limit: 4, name: null });
		const scene = deltas(tv).findLast((d) => d.type === 'tv.scene');
		expect(scene).toMatchObject({ scene: 'tap-for-sound', payload: { scene: 'tap-for-sound' } });
		// Ready for tonight's `sound` check reads the same report.
		expect(app.screens?.audio()).toBe('locked');

		tv.ws.send(JSON.stringify({ type: 'tv:audio', blocked: 'yes' }));
		await until(() => tv.frames.some((f) => f.t === 'reject'));
		expect(tv.frames.find((f) => f.t === 'reject')).toMatchObject({ code: 'bad_request' });

		tv.ws.send(JSON.stringify({ type: 'tv:audio', blocked: false }));
		await until(() => deltas(tv).filter((d) => d.type === 'tv.status').length === claimed + 2);
		expect(deltas(tv).findLast((d) => d.type === 'tv.status')!.screen).toMatchObject({ audioBlocked: false });
		expect(app.screens?.audio()).toBe('ok');
		await bye(tv);
	});

	test("only the seat is the room's TV: a second full stage is a copy until it takes the seat", async () => {
		const a = await connect('tv147s1');
		a.ws.send(JSON.stringify({ type: 'tv:claim' }));
		await until(() => seated(a));
		const b = await connect('tv147s2');
		expect(snapshotOf(b).screen).toMatchObject({ id: 'tv147s2', role: 'main', copy: true });
		// The latest screen state a socket was told: its last `tv.status`, else its snapshot's.
		const told = (c: Client) =>
			(deltas(c).findLast((d) => d.type === 'tv.status')?.screen as TvSnapshot['screen'] | undefined) ??
			snapshotOf(c).screen;
		await until(() => told(a).copy === undefined);

		// "Make this the TV" on the copy: it is the room's TV now, and the old one a copy.
		b.ws.send(JSON.stringify({ type: 'tv:claim' }));
		await until(() => told(b).copy === undefined);
		await until(() => told(a).copy === true);
		await bye(a, b);
	});

	test('a seat move between two sockets of one screen tells the one that lost it it is a copy', async () => {
		const told = (c: Client) =>
			(deltas(c).findLast((d) => d.type === 'tv.status')?.screen as TvSnapshot['screen'] | undefined) ??
			snapshotOf(c).screen;
		const a = await connect('tv147t');
		a.ws.send(JSON.stringify({ type: 'tv:claim' }));
		await until(() => seated(a));
		// A second tab of the same screen opens and takes the seat: the screens list and the phones' status don't move.
		const b = await connect('tv147t');
		await until(() => seated(b));
		await until(() => told(a).copy === true);
		expect(told(b).copy).toBeUndefined();
		await bye(a, b);
	});

	test('a reload goes to an open screen at once, with who asked and when', async () => {
		const tv = await connect('tv147c');
		expect(app.screens?.reload('tv147c', alex)).toBe('sent');
		await until(() => tv.frames.some((f) => f.t === 'event'));
		expect(tv.frames.find((f) => f.t === 'event')!.e).toMatchObject({ kind: 'tv.reload', by: alex });
		await bye(tv);
	});

	test('#5268: a screen silent past a ping, its socket not yet dropped, gets the reload now AND at its next connect', async () => {
		const tv = await connect('tv5268');
		const now = app.now;
		const later = now() + 4_000;
		app.now = () => later;
		try {
			expect(app.screens?.reload('tv5268', alex)).toBe('queued');
		} finally {
			app.now = now;
		}
		await until(() => tv.frames.some((f) => f.t === 'event'));
		const sent = tv.frames.find((f) => f.t === 'event')!.e as { id: string };
		tv.ws.close();
		await until(() => !app.screens!.list().some((s) => s.id === 'tv5268'));
		const back = await connect('tv5268');
		const again = back.frames.find((f) => f.t === 'event');
		// The same order: a page that did it once skips it (`reloadFor`).
		expect((again?.e as { id?: string } | undefined)?.id).toBe(sent.id);
		const done = new Map<string, string>();
		const store = {
			getItem: (k: string) => done.get(k) ?? null,
			setItem: (k: string, v: string) => void done.set(k, v)
		};
		expect(reloadFor(again as ServerFrame, () => store)).toBe(true);
		expect(reloadFor(again as ServerFrame, () => store)).toBe(false);
		// Site data blocked: reading the store, or using it, throws. The page reloads anyway, every time (1706's review).
		const blocked = (): Storage => {
			throw new DOMException('The operation is insecure.', 'SecurityError');
		};
		const broken = {
			getItem: (): string | null => {
				throw new DOMException('denied', 'SecurityError');
			},
			setItem: () => {}
		};
		expect(reloadFor(again as ServerFrame, blocked)).toBe(true);
		expect(reloadFor(again as ServerFrame, blocked)).toBe(true);
		expect(reloadFor(again as ServerFrame, () => broken)).toBe(true);
		await bye(back);
	});

	test('#4610: the TV page reads the frame core sends as an order to reload, and no other frame it hears as one', async () => {
		const tv = await connect('tv147r');
		tv.ws.send(JSON.stringify({ type: 'tv:ping', t0: 1 }));
		await until(() => tv.frames.some((f) => f.type === 'tv:pong'));
		expect(tv.frames.some((f) => isReloadOrder(f as ServerFrame))).toBe(false);
		expect(app.screens?.reload('tv147r', alex)).toBe('sent');
		await until(() => tv.frames.some((f) => f.t === 'event'));
		expect(tv.frames.filter((f) => isReloadOrder(f as ServerFrame))).toEqual([
			expect.objectContaining({ t: 'event', e: expect.objectContaining({ kind: 'tv.reload', by: alex }) })
		]);
		// A notice is an event too, and the party client keeps it (`#notice`); it is not a reload.
		const notice = { t: 'event', e: { kind: 'notice', notice: {} } } as unknown as ServerFrame;
		expect(isReloadOrder(notice)).toBe(false);
		await bye(tv);
	});

	test('a screen away tonight gets ONE queued reload, the newest, first thing when it next connects; never one unknown', async () => {
		const tv = await connect('tv147d');
		tv.ws.close();
		await until(() => !app.screens!.list().some((s) => s.id === 'tv147d'));
		expect(app.screens?.reload('tv147d', alex)).toBe('queued');
		expect(app.screens?.reload('tv147d', { singerId: 'mina' })).toBe('queued');
		expect(app.screens?.reload('never-seen', alex)).toBe('unknown');

		const back = await connect('tv147d');
		const events = back.frames.filter((f) => f.t === 'event');
		expect(events).toHaveLength(1);
		expect(events[0]!.e).toMatchObject({ kind: 'tv.reload', by: { singerId: 'mina' } });
		expect(isReloadOrder(events[0] as ServerFrame)).toBe(true);
		// Before the snapshot: the screen reloads before it applies anything.
		expect(back.frames.findIndex((f) => f.t === 'event')).toBeLessThan(
			back.frames.findIndex((f) => f.t === 'snapshot')
		);
		await bye(back);
		// Delivered once, then cleared.
		const again = await connect('tv147d');
		expect(again.frames.some((f) => f.t === 'event')).toBe(false);
		await bye(again);
		expect(PENDING_RELOAD_MS).toBe(600_000);
	});

	test('a removed screen keeps its socket, is told removed and by whom, stays on the list as removed, and hears no room deltas', async () => {
		const copy = await connect('tv147e');
		expect(app.screens?.remove('tv147e', alex)).toBe('ok');
		await until(() => copy.frames.filter((f) => f.t === 'snapshot').length === 2);
		const told = copy.frames.findLast((f) => f.t === 'snapshot')!.room as TvSnapshot;
		expect(told.screen).toMatchObject({ id: 'tv147e', status: 'removed', removedBy: alex, limit: 4 });
		expect(copy.ws.readyState).toBe(WebSocket.OPEN);
		// D-41: the row stays for "Taken out tonight", naming who.
		expect(app.screens!.screens().find((s) => s.id === 'tv147e')).toMatchObject({ status: 'removed', removedBy: alex });

		// A screen still in the room hears the same change: once it has, the removed one would have too.
		const witness = await connect('tv147e2');
		const before = copy.frames.length;
		const heard = witness.frames.length;
		app.outbox.roomChanged({ key: 'notice.host', by: alex, at: new Date(app.now()).toISOString() });
		await until(() =>
			witness.frames.slice(heard).some((f) => f.t === 'delta' && (f.d ?? []).some((d) => d.type !== 'tv.status'))
		);
		await bye(witness);
		const after = copy.frames
			.slice(before)
			.filter((f) => f.t === 'delta')
			.flatMap((f) => f.d ?? []);
		expect(after.filter((d) => d.type !== 'tv.status')).toEqual([]);
		await bye(copy);
	});

	test('a removed screen let back in is told so on the socket it has, whole, and hears the room again (T-15 §1)', async () => {
		const copy = await connect('tv147f');
		expect(app.screens?.remove('tv147f', alex)).toBe('ok');
		await until(() => copy.frames.filter((f) => f.t === 'snapshot').length === 2);
		expect(app.screens?.restore('tv147f')).toBe('ok');
		// No reconnect: the same socket is sent one snapshot of its own, `ok` and no one named.
		await until(() => copy.frames.filter((f) => f.t === 'snapshot').length === 3, 1_000);
		const back = copy.frames.findLast((f) => f.t === 'snapshot')!.room as TvSnapshot;
		expect(back.screen).toMatchObject({ id: 'tv147f', status: 'ok' });
		expect(back.screen).not.toHaveProperty('removedBy');
		expect(app.screens!.screens().find((s) => s.id === 'tv147f')).toMatchObject({ status: 'ok' });

		const before = copy.frames.length;
		app.outbox.roomChanged({ key: 'notice.host', by: alex, at: new Date(app.now()).toISOString() });
		await until(() =>
			copy.frames.slice(before).some((f) => f.t === 'delta' && (f.d ?? []).some((d) => d.type !== 'tv.status'))
		);
		await bye(copy);
	});

	test('a restore inside the Undo window leaves the screen untouched: no second snapshot', async () => {
		const copy = await connect('tv147g');
		// A second screen removed just after, and left removed: its shut-out timer, the same length and set later, fires
		// after the first one's would have. Once it is told, and the restored one has had all that was sent it, the
		// restored one has had its chance to be told too.
		const other = await connect('tv147g2');
		expect(app.screens?.remove('tv147g', alex)).toBe('ok');
		expect(app.screens?.restore('tv147g')).toBe('ok');
		expect(app.screens?.remove('tv147g2', alex)).toBe('ok');
		await until(() => other.frames.filter((f) => f.t === 'snapshot').length === 2);
		await settled(copy);
		expect(copy.frames.filter((f) => f.t === 'snapshot')).toHaveLength(1);
		expect(app.screens?.restore('tv147g2')).toBe('ok');
		await bye(other);
		await bye(copy);
	});
});
