// NEW-08 (ENC-NGBE-011): the real room and TV channels on a loopback port. One guest's held cheer is never refused
// and leaves their cmd bucket room for their next op (AT-CH-01). Many guests cheering at once reach the TV
// and phones as at most one `cheers` delta a second (AT-CH-02), each carrying the counts per kind, per sender (TV only)
// and the running total; none of the cheers is refused. The song's total then reaches the TV with its end (AT-CH-03).
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE, type ClientEvent, type Media, type Slot } from '$lib/contract';
import type { HubDeps } from '$lib/server/realtime/hub';
import { seedRows } from '$lib/server/db/test-db';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

const envBefore = { data: process.env.DATA_DIR, cap: process.env.ENCORE_MAX_PHONES };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-cheers-per-second-'));
process.env.DATA_DIR = dataDir;
// The default room seats 20 phones; this one seats the 30 guests the acceptance test names, and the singer.
process.env.ENCORE_MAX_PHONES = '31';
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { emitNowPlaying } = await import('$lib/server/realtime/player');
const { advance } = await import('$lib/server/realtime/player-transport');

type CheersDelta = { type: string; total?: number; kinds?: Record<string, number>; senders?: { n: number }[] };
type Frame = { t?: string; opId?: string; code?: string; d?: CheersDelta[] };
interface Client {
	ws: WebSocket;
	frames: { at: number; f: Frame }[];
}

const GUESTS = 30;
let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
const guests: { id: string; sessionToken: string }[] = [];
const sockets = new Map<string, Ws>();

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

beforeAll(() => {
	const app = getApp();
	seedRows(app.db, { media: ['m1'] });
	const tv = createTvChannel(app);
	room = createRoomChannel(app, tv);
	// Colour slots run 1 to 10; guests share them past ten.
	for (let i = 0; i < GUESTS; i++)
		guests.push(app.singers.create(`Fan${i}`, ((i % 10) + 1) as Slot, app.now(), app.activeRoomId));
	server = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			const q = new URL(req.url).searchParams;
			const g = guests.find((x) => x.id === q.get('singer'));
			const data: SocketData =
				q.get('role') === 'tv'
					? { role: 'tv', roomId: app.activeRoomId, tvId: 'tv-new08', joinOrigin: new URL(req.url).origin }
					: { role: 'phone', singerId: g!.id, sessionToken: g!.sessionToken, roomId: app.activeRoomId };
			return srv.upgrade(req, { data }) ? undefined : new Response('no upgrade', { status: 400 });
		},
		websocket: {
			open(ws: Ws) {
				room.open(ws);
				if (ws.data.role === 'tv' && tv.refuseAtOpen(ws)) return;
				room.join(ws);
				if (ws.data.role === 'tv') tv.open(ws);
				else sockets.set(ws.data.singerId!, ws);
				room.present(ws);
			},
			message(ws: Ws, raw) {
				const decoded: unknown = JSON.parse(String(raw));
				const deps = room.depsFor(ws);
				if (ws.data.role === 'tv') tv.heard(ws);
				if (room.envelope(ws, decoded, deps) || decoded === null || typeof decoded !== 'object') return;
				if (ws.data.role === 'tv') tv.message(ws, decoded as ClientEvent, deps);
			},
			pong: (ws: Ws) => tv.ponged(ws),
			close(ws: Ws) {
				if (ws.data.role === 'tv') tv.close(ws);
				room.close(ws);
			}
		}
	});
	room.bind(server);
});

afterAll(() => {
	getApp().state.hydrate([], null);
	getApp().state.setPlayback({ currentEntryId: null, isPlaying: false, positionSec: 0 });
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	if (envBefore.cap === undefined) delete process.env.ENCORE_MAX_PHONES;
	else process.env.ENCORE_MAX_PHONES = envBefore.cap;
	rmSync(dataDir, { recursive: true, force: true });
});

async function connect(query: string): Promise<Client> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?${query}`);
	const client: Client = { ws, frames: [] };
	ws.onmessage = (m) => void client.frames.push({ at: Date.now(), f: JSON.parse(String(m.data)) as Frame });
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error(`${query} did not open`));
	});
	ws.send(JSON.stringify({ t: 'hello' }));
	for (let i = 0; i < 100 && !client.frames.some((x) => x.f.t === 'snapshot'); i++) await Bun.sleep(20);
	return client;
}

const cheersOf = (c: Client, from: number) =>
	c.frames
		.slice(from)
		.flatMap(({ at, f }) =>
			f.t === 'delta' ? (f.d ?? []).filter((x) => x.type === 'cheers').map((d) => ({ at, d })) : []
		);

/** The star's song `turnId` on stage and playing, in a party that is on, so its end goes to Between (T-02). */
function onStage(turnId: string): void {
	const app = getApp();
	if (!star) star = app.singers.create('Star', 1, app.now(), app.activeRoomId);
	app.rooms.start(app.activeRoomId, app.now());
	// Phases by hand, so the phase clock never turns the night (peak from 22:00 local) and the song's end shows
	// Between with its `last`, not a phase card, whatever the hour the suite runs at.
	app.phases.setMode('manual', { singerId: star.id });
	app.state.hydrate(
		[{ id: turnId, singerId: star.id, mediaId: 'm1', status: 'playing', rotationSeq: 0, addedAt: 0 }],
		null
	);
	app.state.setPlayback({ currentEntryId: turnId, isPlaying: true, positionSec: 10 });
}
let star: { id: string } | undefined;

test('AT-CH-01: one guest sends 200 cheers: none refused, a total of 200, and their next op is not rate-limited', async () => {
	onStage('s0');
	const tv = await connect('role=tv');
	const fan = await connect(`role=phone&singer=${guests[0]!.id}`);
	const ws = sockets.get(guests[0]!.id)!;
	const [tAt, fAt] = [tv.frames.length, fan.frames.length];
	// A held Clap: 25 ops of 8, 10 a second, the cmd bucket's own refill.
	for (let i = 0; i < 25; i++) {
		room.envelope(
			ws,
			{ t: 'cmd', opId: `h-${i}`, op: { op: 'react', turnId: 's0', kind: 'clap', n: 8 } },
			room.depsFor(ws)
		);
		await Bun.sleep(100);
	}
	room.envelope(ws, { t: 'cmd', opId: 'after', op: { op: 'play.pause' } }, room.depsFor(ws));
	await Bun.sleep(1_200);

	const answers = fan.frames.slice(fAt).filter((x) => x.f.t === 'ack' || x.f.t === 'reject');
	expect(answers.filter((x) => x.f.t === 'ack' && x.f.opId?.startsWith('h-'))).toHaveLength(25);
	expect(answers.find((x) => x.f.opId === 'after')?.f.code).not.toBe('rate_limited');
	expect(answers.filter((x) => x.f.t === 'reject' && x.f.opId !== 'after')).toEqual([]);
	expect(cheersOf(tv, tAt).at(-1)?.d.total).toBe(200);

	for (const c of [tv, fan]) c.ws.close();
	await Bun.sleep(100);
	// About 4 s of real sleeps, so under CI load it passed bun's default 5 s (#6181).
}, 15_000);

test('AT-CH-02/03: 30 guests cheering: one cheers delta a second with the counts, and the total at the song end', async () => {
	const app = getApp();
	onStage('s1');
	const tv = await connect('role=tv');
	const phones: Client[] = [];
	for (const g of guests) phones.push(await connect(`role=phone&singer=${g.id}`));
	expect(phones.every((p) => p.frames.some((x) => x.f.t === 'snapshot'))).toBe(true);
	expect(sockets.size).toBe(GUESTS);
	const deps = (ws: Ws): HubDeps => ({
		...room.depsFor(ws),
		mediaById: new Map([['m1', making]]),
		prepareAdd: undefined,
		onEntryAdded: undefined
	});
	emitNowPlaying(deps(sockets.get(guests[0]!.id)!));
	await Bun.sleep(400);

	const [tAt, pAt] = [tv.frames.length, phones[0]!.frames.length];
	const started = Date.now();
	// 3 s of every guest holding Clap: 4 ops a second each, 2 cheers an op.
	let sent = 0;
	for (let beat = 0; beat < 12; beat++) {
		for (const g of guests) {
			room.envelope(
				sockets.get(g.id)!,
				{ t: 'cmd', opId: `c-${g.id}-${beat}`, op: { op: 'react', turnId: 's1', kind: 'clap', n: 2 } },
				deps(sockets.get(g.id)!)
			);
			sent += 2;
		}
		await Bun.sleep(250);
	}
	// The second's last count goes out by the end of the next.
	await Bun.sleep(1_500);
	const elapsed = Date.now() - started;

	const refused = phones.flatMap((p) => p.frames.filter((x) => x.f.t === 'reject'));
	expect(refused).toEqual([]);

	const onTv = cheersOf(tv, tAt);
	expect(onTv.length).toBeGreaterThan(1);
	expect(onTv.length).toBeLessThanOrEqual(Math.ceil(elapsed / 1000) + 1);
	// A second apart on the server; each socket's 250 ms window can move one by up to that.
	for (let i = 1; i < onTv.length; i++) expect(onTv[i]!.at - onTv[i - 1]!.at).toBeGreaterThan(700);
	const last = onTv.at(-1)!.d;
	expect(last.total).toBe(sent);
	expect(last.kinds).toEqual({ clap: sent });
	expect(last.senders).toHaveLength(GUESTS);
	expect(last.senders!.every((s) => s.n === 24)).toBe(true);

	// A phone's copy has the counts but no one's own.
	const onPhone = cheersOf(phones[0]!, pAt);
	expect(onPhone.length).toBeLessThanOrEqual(Math.ceil(elapsed / 1000) + 1);
	expect(onPhone.at(-1)!.d.total).toBe(sent);
	expect(onPhone.at(-1)!.d.senders).toBeUndefined();

	// AT-CH-03: the song's total reaches the TV with the song's end, on the TV that watched and on one that comes later.
	const tEnd = tv.frames.length;
	advance(deps(sockets.get(guests[0]!.id)!), 'finished');
	// Wait on the frame itself, up to 2 s, not a fixed pause a loaded host can outrun.
	const endLasts = () => tv.frames.slice(tEnd).flatMap(({ f }) => lastsIn(f));
	for (let i = 0; i < 100 && !endLasts().some((l) => l.cheers === sent); i++) await Bun.sleep(20);
	expect(app.lastSong?.turnId).toBe('s1');
	expect(app.lastSong?.cheers).toBe(sent);
	expect(endLasts()).toContainEqual(expect.objectContaining({ cheers: sent }));
	const later = await connect('role=tv');
	expect(later.frames.flatMap(({ f }) => lastsIn(f))).toContainEqual(expect.objectContaining({ cheers: sent }));

	for (const c of [tv, later, ...phones]) c.ws.close();
	await Bun.sleep(100);
}, 15_000);

test('#6108: a graceful stop clears the waiting once-a-second send, so it never fires into a stopping room', async () => {
	onStage('s2');
	const tv = await connect('role=tv');
	const fan = await connect(`role=phone&singer=${guests[1]!.id}`);
	const ws = sockets.get(guests[1]!.id)!;
	await Bun.sleep(1_100);
	const react = (opId: string) =>
		room.envelope(ws, { t: 'cmd', opId, op: { op: 'react', turnId: 's2', kind: 'clap' } }, room.depsFor(ws));
	// The first after a quiet second goes out at once; the second waits for the second's end.
	react('stop-1');
	// Past the socket's 250 ms window, so the first has reached the TV; still inside the second.
	await Bun.sleep(400);
	expect(cheersOf(tv, 0).at(-1)?.d.total).toBe(1);
	const tAt = tv.frames.length;
	react('stop-2');
	room.flushOps();
	await Bun.sleep(1_300);
	expect(cheersOf(tv, tAt).map(({ d }) => d.total)).toEqual([]);

	for (const c of [tv, fan]) c.ws.close();
	await Bun.sleep(100);
});

/** Every `last` (a TvLastSong) anywhere in a frame. */
function lastsIn(v: unknown): { cheers?: number }[] {
	if (v === null || typeof v !== 'object') return [];
	return Object.entries(v).flatMap(([k, x]) => [
		...(k === 'last' && x && typeof x === 'object' ? [x as { cheers?: number }] : []),
		...lastsIn(x)
	]);
}
