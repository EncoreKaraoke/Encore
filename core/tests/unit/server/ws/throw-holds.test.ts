// #5721: a command that throws is rolled back (#5428 slice 6), and so is what it did to room memory outside the line.
// Its TV notices, its phones' `event` frames and its cheer wait for the commit, so no screen shows any of them, and
// the broadcast it had waiting is dropped, not sent by the next command. The real room and TV channels, on loopback.
import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE, type ClientEvent, type Media } from '$lib/contract';
import type { HubDeps } from '$lib/server/realtime/hub';
import { seedRows } from '$lib/server/db/test-db';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

const envBefore = { data: process.env.DATA_DIR };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-throw-holds-'));
process.env.DATA_DIR = dataDir;
const { ownApp, bootPassesDone } = await import('../own-app');
ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { emitNowPlaying } = await import('$lib/server/realtime/player');
const { doLeave } = await import('$lib/server/singers/leave');

type Frame = {
	t?: string;
	opId?: string;
	code?: string;
	rev?: number;
	e?: { kind?: string };
	d?: { type: string; notices?: { key: string }[]; recent?: unknown[] }[];
};
interface Client {
	ws: WebSocket;
	frames: Frame[];
}

let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
let ana: { id: string; sessionToken: string };
let boId: string;
let phoneWs: Ws | undefined;
let phone: Client;
let tv: Client;

// Still being made, so nothing here starts the song's timers on the process's one app.
const making: Media = {
	id: 'm1',
	source: 'youtube',
	sourceRef: 'x',
	title: 'm1',
	durationSec: 100,
	stemStatus: 'queued',
	lyricsStatus: 'ready',
	instrumentalRef: undefined,
	songProfile: EMPTY_SONG_PROFILE
};

async function until<T>(read: () => T | undefined, ms = 2_000): Promise<T | undefined> {
	const deadline = Date.now() + ms;
	for (;;) {
		const got = read();
		if (got !== undefined || Date.now() > deadline) return got;
		await Bun.sleep(20);
	}
}

async function connect(query: string): Promise<Client> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?${query}`);
	const client: Client = { ws, frames: [] };
	ws.onmessage = (m) => void client.frames.push(JSON.parse(String(m.data)) as Frame);
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error(`${query} did not open`));
	});
	ws.send(JSON.stringify({ t: 'hello' }));
	await until(() => client.frames.find((f) => f.t === 'snapshot'));
	return client;
}

// This file's app. By the cleanup, `ownApp()` has put the one before it back, so `getApp()` is not it (#5732).
let owned: ReturnType<typeof getApp>;

beforeAll(async () => {
	const app = (owned = getApp());
	seedRows(app.db, { media: ['m1'] });
	const tvChannel = createTvChannel(app);
	room = createRoomChannel(app, tvChannel);
	ana = app.singers.create('Ana', 1, app.now(), app.activeRoomId);
	const bo = app.singers.create('Bo', 2, app.now(), app.activeRoomId);
	boId = bo.id;
	server = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const isTv = new URL(req.url).searchParams.get('role') === 'tv';
			const data: SocketData = isTv
				? { role: 'tv', roomId: app.activeRoomId, tvId: 'tv5721', joinOrigin: new URL(req.url).origin }
				: { role: 'phone', singerId: ana.id, sessionToken: ana.sessionToken, roomId: app.activeRoomId };
			return srv.upgrade(req, { data }) ? undefined : new Response('no upgrade', { status: 400 });
		},
		websocket: {
			open(ws: Ws) {
				room.open(ws);
				if (ws.data.role === 'tv' && tvChannel.refuseAtOpen(ws)) return;
				room.join(ws);
				if (ws.data.role === 'tv') tvChannel.open(ws);
				else phoneWs = ws;
				room.present(ws);
			},
			message(ws: Ws, raw) {
				const decoded: unknown = JSON.parse(String(raw));
				const deps = room.depsFor(ws);
				if (ws.data.role === 'tv') tvChannel.heard(ws);
				if (room.envelope(ws, decoded, deps) || decoded === null || typeof decoded !== 'object') return;
				if (ws.data.role === 'tv') tvChannel.message(ws, decoded as ClientEvent, deps);
			},
			// As server.ts: a TV's pong is it heard. Without it the TV, silent after its hello, is dropped 6 s in
			// (`TV_SILENT_MS`), and a slow run's later tests hear nothing on it (#5732).
			pong(ws: Ws) {
				if (ws.data.role === 'tv') tvChannel.ponged(ws);
			},
			close(ws: Ws) {
				if (ws.data.role === 'tv') tvChannel.close(ws);
				room.close(ws);
			}
		}
	});
	room.bind(server);
	// A boot pass's `queue:sync` would land as a rev of its own mid-test (#5679).
	await bootPassesDone(app);
	// Bo's song on stage, which Ana may cheer.
	app.state.hydrate(
		[{ id: 's1', singerId: bo.id, mediaId: 'm1', status: 'playing', rotationSeq: 0, addedAt: 0 }],
		null
	);
	app.state.setPlayback({ currentEntryId: 's1', isPlaying: true, positionSec: 10 });
	phone = await connect('role=phone');
	tv = await connect('role=tv');
	emitNowPlaying(deps());
	await Bun.sleep(300);
	// The boot passes and two sockets' snapshots can pass Bun's 5 s hook default under the full suite (#6147).
}, 20_000);

afterAll(() => {
	phone?.ws.close();
	tv?.ws.close();
	owned?.state.hydrate([], null);
	owned?.state.setPlayback({ currentEntryId: null, isPlaying: false, positionSec: 0 });
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

function deps(): HubDeps {
	return {
		...room.depsFor(phoneWs!),
		mediaById: new Map([['m1', making]]),
		prepareAdd: undefined,
		onEntryAdded: undefined
	};
}

/** Runs `run` as a command that throws once it is done, as one whose commit fails does. */
function throwsAfter(run: () => void): void {
	const err = spyOn(console, 'error').mockImplementation(() => {});
	try {
		expect(() =>
			getApp().state.atomically(() => {
				run();
				throw new Error('part-way');
			})
		).toThrow('part-way');
	} finally {
		err.mockRestore();
	}
}

const deltas = (c: Client, from: number) => c.frames.slice(from).flatMap((f) => (f.t === 'delta' ? (f.d ?? []) : []));
const events = (c: Client, from: number, kind: string) => c.frames.slice(from).filter((f) => f.e?.kind === kind);
const tvNotices = (from: number) => deltas(tv, from).filter((d) => d.type === 'tv.notice');
const lastRev = (c: Client) => c.frames.findLast((f) => f.t === 'delta')?.rev ?? -1;
/** A broadcast outside any command, with nothing new in it: the TV's screen as the room now has it. */
async function settle(): Promise<void> {
	room.broadcast(null);
	// Until neither socket has heard anything for 300 ms: the phone's frames go out in batches.
	let heard = -1;
	for (let i = 0; i < 20 && heard !== phone.frames.length + tv.frames.length; i++) {
		heard = phone.frames.length + tv.frames.length;
		await Bun.sleep(300);
	}
}

test('a command that publishes then throws sends no screen anything, and leaves no broadcast for the next one', async () => {
	await settle();
	const [pAt, tAt, rev] = [phone.frames.length, tv.frames.length, lastRev(phone)];
	const line = getApp().state.entries.map((e) => e.id);
	throwsAfter(() => {
		getApp().state.applyQueueOp({
			op: 'line.add',
			entry: { id: 'e1', singerId: ana.id, mediaId: 'm1', status: 'queued', rotationSeq: 1, addedAt: 1 }
		});
		room.broadcast(null);
	});
	await Bun.sleep(250);
	expect(getApp().state.entries.map((e) => e.id)).toEqual(line);
	expect(phone.frames.slice(pAt).filter((f) => f.t === 'delta')).toEqual([]);
	expect(tv.frames.slice(tAt).filter((f) => f.t === 'delta')).toEqual([]);
	// The next change outside a command is one rev: the thrown command's broadcast went with it.
	getApp().outbox.roomChanged();
	expect(await until(() => (lastRev(phone) > rev ? lastRev(phone) : undefined))).toBe(rev + 1);
	await Bun.sleep(250);
	expect(lastRev(phone)).toBe(rev + 1);
});

test("a TV notice and a phone's notice event of a command that threw are never shown", async () => {
	await settle();
	const [pAt, tAt] = [phone.frames.length, tv.frames.length];
	const at = new Date(getApp().now()).toISOString();
	const by = { singerId: ana.id };
	throwsAfter(() => {
		getApp().outbox.songFailed(by);
		getApp().outbox.roomChanged({ key: 'notice.phase', by, what: 'peak', at });
	});
	await settle();
	expect(tvNotices(tAt)).toEqual([]);
	expect(events(phone, pAt, 'notice')).toEqual([]);
	// The same, committed: the TV shows both, and the phone hears its notice.
	getApp().state.atomically(() => {
		getApp().outbox.songFailed(by);
		getApp().outbox.roomChanged({ key: 'notice.phase', by, what: 'peak', at });
	});
	const shown = await until(() => tvNotices(tAt).at(-1));
	expect(shown?.notices?.map((n) => n.key).sort()).toEqual(['fail.tv', 'notice.phase']);
	expect(await until(() => events(phone, pAt, 'notice')[0])).toBeDefined();
});

test("a phase switch's prompt and notice of a command that threw reach no phone", async () => {
	await settle();
	const pAt = phone.frames.length;
	const now = getApp().now();
	const step = {
		changed: true,
		prompt: {
			to: 'late' as const,
			askedAt: new Date(now).toISOString(),
			switchesAt: new Date(now + 60_000).toISOString(),
			askedOf: { singerId: ana.id }
		}
	};
	throwsAfter(() => getApp().outbox.phaseChanged(step, { singerId: ana.id }));
	await settle();
	expect(events(phone, pAt, 'phase.prompt')).toEqual([]);
	getApp().state.atomically(() => getApp().outbox.phaseChanged(step, { singerId: ana.id }));
	expect(await until(() => events(phone, pAt, 'phase.prompt')[0])).toBeDefined();
});

test('a cheer whose command threw is not counted: the TV never shows it, and the next one is the first', async () => {
	await settle();
	const tAt = tv.frames.length;
	const clap = (opId: string) =>
		room.envelope(phoneWs!, { t: 'cmd', opId, op: { op: 'react', turnId: 's1', kind: 'clap' } }, deps());
	// The cheer is counted, then its record's write fails.
	const record = spyOn(getApp().nights, 'cheered').mockImplementation(() => {
		throw new Error('SQLITE_BUSY: database is locked');
	});
	const err = spyOn(console, 'error').mockImplementation(() => {});
	try {
		clap('op-clap-1');
	} finally {
		record.mockRestore();
		err.mockRestore();
	}
	expect((await until(() => phone.frames.find((f) => f.opId === 'op-clap-1')))?.code).toBe('internal');
	await settle();
	expect(deltas(tv, tAt).filter((d) => d.type === 'cheers')).toEqual([]);
	clap('op-clap-2');
	const cheered = await until(() => deltas(tv, tAt).findLast((d) => d.type === 'cheers'));
	expect(cheered?.recent).toHaveLength(1);
});

// Last: it moves the night's phase, which the tests above do not expect.
test("a switch held for the song's end, landing in a command that threw, tells no phone or TV", async () => {
	const app = getApp();
	const ana$ = { singerId: ana.id };
	const phaseNotice = (from: number) => tvNotices(from).filter((d) => d.notices?.some((n) => n.key === 'notice.phase'));
	// Ana's pick of Late, held for the song: the stage's hand-off lands it (the phase clock's own rules are phases.ts's).
	const landed = spyOn(app.phases, 'songEnded').mockReturnValue({ changed: true, switched: 'late' });
	const picker = spyOn(app.phases, 'heldBy').mockReturnValue(ana$);
	// The hand-off's own publish carries the switch to the TV.
	const handOff = () => {
		app.outbox.songEnded();
		room.broadcast(null);
	};
	try {
		// A hand-off that throws: neither the phone nor the TV hears of it.
		await settle();
		let [pAt, tAt] = [phone.frames.length, tv.frames.length];
		throwsAfter(handOff);
		await settle();
		expect(events(phone, pAt, 'notice')).toEqual([]);
		expect(phaseNotice(tAt)).toEqual([]);
		// The same, committed: both do.
		[pAt, tAt] = [phone.frames.length, tv.frames.length];
		app.state.atomically(handOff);
		expect(await until(() => events(phone, pAt, 'notice')[0])).toBeDefined();
		// #5731: on the wire, the hand-off's delta lands before the notice that describes it.
		const kinds = phone.frames.slice(pAt).map((f) => f.t);
		expect(kinds.indexOf('delta')).toBeGreaterThan(-1);
		expect(kinds.indexOf('delta')).toBeLessThan(kinds.indexOf('event'));
		expect(await until(() => phaseNotice(tAt)[0])).toBeDefined();
	} finally {
		landed.mockRestore();
		picker.mockRestore();
	}
});

// After the phase test: Bo leaves the room.
test("#5731: a one-person event (Bo's leave declines Ana's duet ask) lands after the delta that ends the ask", async () => {
	const app = getApp();
	app.state.applyQueueOp({
		op: 'line.add',
		entry: { id: 'a1', singerId: ana.id, mediaId: 'm1', status: 'queued', rotationSeq: 1, addedAt: 1 }
	});
	app.state.applyQueueOp({
		op: 'duet.invite',
		id: 'a1',
		to: boId,
		expiresAt: new Date(app.now() + 60_000).toISOString()
	});
	await settle();
	const pAt = phone.frames.length;
	doLeave(app, boId);
	expect(await until(() => events(phone, pAt, 'notice')[0])).toBeDefined();
	const kinds = phone.frames.slice(pAt).map((f) => f.t);
	expect(kinds.indexOf('delta')).toBeGreaterThan(-1);
	expect(kinds.indexOf('delta')).toBeLessThan(kinds.indexOf('event'));
});
