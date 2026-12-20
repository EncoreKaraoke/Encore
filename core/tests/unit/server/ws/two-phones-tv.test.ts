// ENC-API-099 (API-01): two phone sockets and one TV socket on the real room and TV channels, served by Bun on a
// loopback port. Each moment is loaded through the real fixture door (D-32), which publishes over that server, and
// the three snapshots must agree on the singer, the line, the headcount and the cheers. Then: one protocol and one
// API surface, so no frame carries a version and no `/api/` path is versioned (05 phase 3).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import type { RequestEvent } from '@sveltejs/kit';
import { at } from '$test';
import type { ClientEvent, ClientFrame, ServerFrame } from '$lib/contract';
import type { RoomSnapshot, TvSnapshot } from '$lib/contract/state';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';
import { routeEvent } from '../http/route-event';

// The door reads the room through getApp(), which opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = { data: process.env.DATA_DIR, fixtures: process.env.ENCORE_FIXTURES };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-099-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();
process.env.ENCORE_FIXTURES = '1';

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { handleFixture } = await import('$lib/server/dev/fixture-route');
const { EXPIRED_CODE, ROTATED_CODE } = await import('$lib/server/dev/fixture-tv-states');
const { parseClientFrame } = await import('$lib/contract/socket');

type Frame = { t?: string; rev?: number; room?: RoomSnapshot } & Record<string, unknown>;

/** One client socket and every JSON frame it has heard. */
interface Client {
	ws: WebSocket;
	frames: Frame[];
}

let server: Server<SocketData>;
let clients: { ana: Client; ben: Client; tv: Client };
/** Upgrade data of sockets opened with `?unjoined`, which never subscribe to the room's topic. */
const unjoined = new WeakSet<SocketData>();

/** The socket handlers in server.ts's order, over the real channels. */
function serve() {
	const app = getApp();
	const tv = createTvChannel(app);
	const room = createRoomChannel(app, tv);
	const singers = {
		ana: app.singers.create('Ana', 1, app.now(), app.activeRoomId),
		ben: app.singers.create('Ben', 2, app.now(), app.activeRoomId)
	};
	const s = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const url = new URL(req.url);
			const role = url.searchParams.get('role') ?? 'phone';
			const who = url.searchParams.get('as') as 'ana' | 'ben' | null;
			const singer = who ? singers[who] : undefined;
			const data: SocketData = {
				role,
				singerId: role === 'tv' ? undefined : singer?.id,
				sessionToken: singer?.sessionToken,
				roomId: app.activeRoomId,
				// What its QR opens: server.ts reads it from the TV's own request.
				...(role === 'tv' && { joinOrigin: url.origin })
			};
			if (url.searchParams.has('unjoined')) unjoined.add(data);
			return srv.upgrade(req, { data }) ? undefined : new Response('no upgrade', { status: 400 });
		},
		websocket: {
			open(ws: Ws) {
				room.open(ws);
				// A socket that never joins the room, as one its role refused at open.
				if (unjoined.has(ws.data) || tv.refuseAtOpen(ws)) return;
				room.join(ws);
				tv.open(ws);
				room.present(ws);
			},
			message(ws: Ws, raw) {
				const decoded: unknown = JSON.parse(String(raw));
				const deps = room.depsFor(ws);
				tv.heard(ws);
				if (room.envelope(ws, decoded, deps) || decoded === null || typeof decoded !== 'object') return;
				const evt = decoded as ClientEvent;
				tv.message(ws, evt, deps);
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

async function connect(query: string): Promise<Client> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?${query}`);
	const client: Client = { ws, frames: [] };
	ws.onmessage = (m) => client.frames.push(JSON.parse(String(m.data)) as Frame);
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error(`socket ${query} did not open`));
	});
	ws.send(JSON.stringify({ t: 'hello' }));
	return client;
}

/** Loads a moment through the fixture door, as a loopback caller, publishing over the test's server. */
async function load(moment: string, state?: string): Promise<number> {
	const url = new URL('http://127.0.0.1/api/dev/fixture');
	const request = new Request(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ at: moment, state })
	});
	const cookies = { get: () => undefined };
	const event = routeEvent({
		url,
		request,
		cookies,
		getClientAddress: () => '127.0.0.1',
		platform: { server }
	}) as unknown as RequestEvent;
	const res = await handleFixture(event);
	expect(res?.status, `POST /api/dev/fixture { at: ${moment} }`).toBe(200);
	return ((await res!.json()) as { rev: number }).rev;
}

/** The snapshot a client heard for that fixture load: the first `snapshot` frame at that rev past `from`, the frames
 *  it had before the load (the room's own snapshots count their revs separately, so a rev alone can collide). */
async function snapshotAt<S = RoomSnapshot>(client: Client, rev: number, from: number): Promise<S> {
	const deadline = Date.now() + 5_000;
	for (;;) {
		const frame = client.frames.slice(from).find((f) => f.t === 'snapshot' && f.rev === rev);
		if (frame?.room) return frame.room as S;
		if (Date.now() > deadline) throw new Error(`no snapshot at rev ${rev}`);
		await Bun.sleep(10);
	}
}

/** What every phone in the room must agree on (API-01). */
const agreed = (s: RoomSnapshot) => ({
	singer: s.now?.singer.singerId ?? null,
	line: s.turns.map((t) => t.id),
	headcount: s.people.length,
	here: s.people.filter((p) => p.here).length,
	cheers: { people: s.cheers.people, cheering: s.cheers.cheering }
});

/** The same room as a TV is sent it (D-21, #2587): the singer, the line still to sing (the first 6, by place) and
 *  who's here. A TV snapshot carries no cheers and only the people it shows. */
const asTv = (s: RoomSnapshot) => ({
	singer: s.now?.singer.singerId ?? null,
	line: s.turns
		.filter((t) => t.id !== s.now?.turnId && t.place !== null)
		.sort((a, b) => a.place! - b.place!)
		.slice(0, 6)
		.map((t) => t.id),
	here: s.people.filter((p) => p.here).length
});
const agreedTv = (tv: TvSnapshot) => ({
	singer: tv.now?.singer.singerId ?? null,
	line: tv.line.turns.map((t) => t.id),
	here: tv.here.count
});

beforeAll(async () => {
	server = serve();
	clients = { ana: await connect('as=ana'), ben: await connect('as=ben'), tv: await connect('role=tv') };
});

afterAll(() => {
	for (const c of Object.values(clients ?? {})) c.ws.close();
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	if (envBefore.fixtures === undefined) delete process.env.ENCORE_FIXTURES;
	else process.env.ENCORE_FIXTURES = envBefore.fixtures;
	rmSync(dataDir, { recursive: true, force: true });
});

describe('API-01: two phones and a TV see one room', () => {
	for (const moment of ['arrive', 'theo', 'duet', 'late', 'crowd20'])
		test(`at ${moment}: the same singer, line order, headcount and cheers on all three snapshots`, async () => {
			const from = { ana: clients.ana.frames.length, ben: clients.ben.frames.length, tv: clients.tv.frames.length };
			const rev = await load(moment);
			const [ana, ben, tv] = await Promise.all([
				snapshotAt(clients.ana, rev, from.ana),
				snapshotAt(clients.ben, rev, from.ben),
				snapshotAt<TvSnapshot>(clients.tv, rev, from.tv)
			]);
			expect(agreed(ben)).toEqual(agreed(ana));
			// The TV is sent its own TvSnapshot of the same room (#2587), never the phones' RoomSnapshot.
			expect(tv.screen.role).toBe('main');
			expect(agreedTv(tv)).toEqual(asTv(ana));
			// Not vacuous: what they agree on is the moment itself, as party.js wrote it.
			const fixture = JSON.parse(readFileSync(at(`tests/fixtures/party/${moment}.json`), 'utf8'))
				.snapshot as RoomSnapshot;
			// The file names who's cheering by singer id; the wire by first name (fixture-cheers.test.ts).
			const first = new Map(fixture.people.map((p) => [p.singerId, p.firstName]));
			fixture.cheers.cheering = fixture.cheers.cheering.map((id) => first.get(id) ?? id);
			expect(agreed(ana)).toEqual(agreed(fixture));
			expect(agreed(ana).headcount).toBeGreaterThan(0);
		});
});

describe("#2587: T-01's fixture states, as the TV is sent them", () => {
	/** The TV's and a phone's snapshot of `doors` with that state. */
	async function doors(state: string) {
		const from = { ana: clients.ana.frames.length, tv: clients.tv.frames.length };
		const rev = await load('doors', state);
		const [ana, tv] = await Promise.all([
			snapshotAt(clients.ana, rev, from.ana),
			snapshotAt<TvSnapshot>(clients.tv, rev, from.tv)
		]);
		expect(ana.turns, 'a phone still hears its RoomSnapshot').toBeArray();
		return tv;
	}

	test('T-01/joined: a newcomer is the newest here, on attract', async () => {
		const tv = await doors('T-01/joined');
		expect(tv.scene).toBe('attract');
		expect(tv.here.newest[0]?.singerId).toBe('theo');
		expect(tv.people.theo?.firstName).toBe('Theo');
	});
	test('T-01/waiting: the box is still starting', async () => {
		expect((await doors('T-01/waiting')).scene).toBe('waiting');
	});
	test('T-01/expired: a new code, the old one as previousCode', async () => {
		const tv = await doors('T-01/expired');
		expect(tv.room).toMatchObject({ code: ROTATED_CODE, previousCode: EXPIRED_CODE });
		// The test box is loopback-only, so no join URL is sent (TVS-52); tv-snapshot.test.ts checks the URL takes the code.
		expect(tv.room.joinUrl).toBeNull();
	});
	test('T-01/full: the room at its cap of 20', async () => {
		const tv = await doors('T-01/full');
		expect(tv.room).toMatchObject({ full: true, cap: 20 });
		expect(tv.here.count).toBe(20);
		expect(tv.scene).toBe('attract');
	});

	test('a TV and a phone that resync (the real room moved on) are each sent the fixture again', async () => {
		await doors('T-01/waiting');
		const fixtureEpoch = clients.tv.frames.findLast((f) => f.t === 'snapshot')!.epoch;
		const from = { ana: clients.ana.frames.length, tv: clients.tv.frames.length };
		for (const c of [clients.ana, clients.tv]) c.ws.send(JSON.stringify({ t: 'resync' }));
		const next = async (c: Client, i: number) => {
			const deadline = Date.now() + 5_000;
			for (;;) {
				const f = c.frames.slice(i).find((x) => x.t === 'snapshot');
				if (f) return f;
				if (Date.now() > deadline) throw new Error('no snapshot after resync');
				await Bun.sleep(10);
			}
		};
		const [ana, tv] = await Promise.all([next(clients.ana, from.ana), next(clients.tv, from.tv)]);
		expect(tv.epoch).toBe(fixtureEpoch);
		expect((tv.room as unknown as TvSnapshot).scene).toBe('waiting');
		expect(ana.epoch).toBe(fixtureEpoch);
		expect((ana.room as { turns?: unknown }).turns, 'a phone hears a RoomSnapshot, not the TV one').toBeArray();
	});

	test("a phone's hello after a fixture load is sent the fixture's RoomSnapshot; before any load, the real room", async () => {
		// Each socket's first snapshot answered its hello on connect, before the door had loaded a room.
		const first = clients.ana.frames.find((f) => f.t === 'snapshot')!;
		await doors('T-01/joined');
		const fixtureEpoch = clients.tv.frames.findLast((f) => f.t === 'snapshot')!.epoch;
		expect(first.epoch).not.toBe(fixtureEpoch);
		const from = clients.ana.frames.length;
		clients.ana.ws.send(JSON.stringify({ t: 'hello' }));
		const deadline = Date.now() + 5_000;
		let f = clients.ana.frames.slice(from).find((x) => x.t === 'snapshot');
		while (!f && Date.now() < deadline) {
			await Bun.sleep(10);
			f = clients.ana.frames.slice(from).find((x) => x.t === 'snapshot');
		}
		expect(f?.epoch).toBe(fixtureEpoch);
		expect((f?.room as { turns?: unknown }).turns, 'a phone hears a RoomSnapshot, not the TV one').toBeArray();
	});

	test("a socket that hasn't joined the room says hello after a fixture load and is sent the real room", async () => {
		const stranger = await connect('as=ben&unjoined');
		try {
			await doors('T-01/joined');
			const fixtureEpoch = clients.tv.frames.findLast((f) => f.t === 'snapshot')!.epoch;
			const from = stranger.frames.length;
			stranger.ws.send(JSON.stringify({ t: 'hello' }));
			const deadline = Date.now() + 5_000;
			let f = stranger.frames.slice(from).find((x) => x.t === 'snapshot');
			while (!f && Date.now() < deadline) {
				await Bun.sleep(10);
				f = stranger.frames.slice(from).find((x) => x.t === 'snapshot');
			}
			expect(f, 'its hello is still answered').toBeDefined();
			expect(f!.epoch).not.toBe(fixtureEpoch);
		} finally {
			stranger.ws.close();
		}
	});
});

test('#4133: a phone’s and a TV’s first snapshot name the build core serves, so an older page knows to move', async () => {
	const { servedBuild } = await import('$lib/server/build-version');
	const before = servedBuild.version;
	servedBuild.version = '1765300000000';
	const phone = await connect('as=ana');
	const screen = await connect('role=tv');
	try {
		for (const c of [phone, screen]) {
			const deadline = Date.now() + 5_000;
			while (!c.frames.some((f) => f.t === 'snapshot') && Date.now() < deadline) await Bun.sleep(10);
			expect(c.frames.find((f) => f.t === 'snapshot')?.build).toBe('1765300000000');
		}
	} finally {
		servedBuild.version = before;
		phone.ws.close();
		screen.ws.close();
	}
});

describe('one protocol, one API surface (05 phase 3)', () => {
	test('no frame any socket heard carries a version field', () => {
		const heard = Object.values(clients).flatMap((c) => c.frames);
		expect(heard.length).toBeGreaterThan(0);
		for (const frame of heard) for (const key of ['v', 'version', 'protocol']) expect(frame).not.toHaveProperty(key);
	});

	test('the client frame guard keeps no version field, and the frame types declare none', () => {
		const hello = parseClientFrame({ t: 'hello', v: 2, version: 2 });
		expect(hello.ok && hello.frame).toEqual({ t: 'hello' });
		// The frame types: no member of either union, in either direction, declares one (typecheck:tests). A key added
		// to any frame makes `Versioned` that key, and the `true` below no longer fits.
		type KeysOf<U> = U extends unknown ? keyof U : never;
		type Versioned = Extract<KeysOf<ClientFrame | ServerFrame>, 'v' | 'version' | 'protocol'>;
		const none: [Versioned] extends [never] ? true : Versioned = true;
		expect(none).toBe(true);
	});

	test('no path under /api/ is versioned', () => {
		const versioned: string[] = [];
		const walk = (dir: string) => {
			for (const name of readdirSync(dir)) {
				const path = join(dir, name);
				if (!statSync(path).isDirectory()) continue;
				if (/^v\d+$/i.test(name)) versioned.push(path);
				walk(path);
			}
		};
		walk(at('src/routes/api'));
		expect(versioned).toEqual([]);
	});
});
