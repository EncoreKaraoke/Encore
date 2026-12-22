// #3822: a host's pending hand-over invite (D-40) is on the host's own sockets only, but the delta ring logs the room
// as a TV sees it. A host whose phone drops while the invite is answered, then says `hello {epoch, rev}`, gets a
// replay that must clear the ended invite, not only re-add a still-pending one. The real room channel on loopback.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import type { SocketData, Ws } from '$lib/server/ws/socket-data';

const envBefore = { data: process.env.DATA_DIR, backfill: process.env.ENCORE_LYRICS_BACKFILL };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-invite-replay-'));
process.env.DATA_DIR = dataDir;
// No backfill align jobs: with no worker, each one's first dispatch publishes a `media:status`, and one landing between
// a replay and the next hello moves the rev that hello names, so the "nothing missed" answer never comes.
process.env.ENCORE_LYRICS_BACKFILL = '0';
const { ownApp, bootPassesDone } = await import('../own-app');
ownApp();

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { sendInvite, answerInvite } = await import('$lib/server/rooms/handover');

type Host = { invite?: unknown } | null;
type Frame = {
	t?: string;
	epoch?: string;
	rev?: number;
	room?: { room?: { host?: Host } };
	d?: { type: string; patch?: { host?: Host } }[];
};

let server: Server<SocketData>;
let room: ReturnType<typeof createRoomChannel>;
let ana: { id: string; sessionToken: string };
let ben: { id: string; sessionToken: string };

beforeAll(async () => {
	const app = getApp();
	// The boot passes end in a `queue:sync`, which would move the rev mid-test too.
	await bootPassesDone(app);
	room = createRoomChannel(app, createTvChannel(app));
	ana = app.singers.create('Ana', 1, app.now(), app.activeRoomId);
	ben = app.singers.create('Ben', 2, app.now(), app.activeRoomId);
	// One process runs many room tests on the one app: whoever another file left as host steps down first.
	app.rooms.releaseHost(app.activeRoomId);
	app.rooms.takeHost(app.activeRoomId, ana.id, app.now());
	server = Bun.serve<SocketData>({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req, srv) {
			// `?as=anon`: a socket with no singer, as a phone that hasn't joined; `?as=ben`: Ben's phone.
			const as = new URL(req.url).searchParams.get('as');
			const who = as === 'ben' ? ben : as === 'anon' ? null : ana;
			const data: SocketData = {
				role: 'phone',
				singerId: who?.id,
				sessionToken: who?.sessionToken,
				roomId: app.activeRoomId
			};
			return srv.upgrade(req, { data }) ? undefined : new Response('no upgrade', { status: 400 });
		},
		websocket: {
			open(ws: Ws) {
				room.open(ws);
				room.join(ws);
				room.present(ws);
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
});

afterAll(() => {
	getApp().rooms.releaseHost(getApp().activeRoomId);
	void server?.stop(true);
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	if (envBefore.backfill === undefined) delete process.env.ENCORE_LYRICS_BACKFILL;
	else process.env.ENCORE_LYRICS_BACKFILL = envBefore.backfill;
	rmSync(dataDir, { recursive: true, force: true });
});

async function connect(frames: Frame[], as = 'ana'): Promise<WebSocket> {
	const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?as=${as}`);
	ws.onmessage = (m) => void frames.push(JSON.parse(String(m.data)) as Frame);
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error('the socket did not open'));
	});
	return ws;
}

/** Polls until `ok` holds, failing by name after 2 s. */
async function until(what: string, ok: () => boolean): Promise<void> {
	for (let i = 0; i < 100; i++) {
		if (ok()) return;
		await Bun.sleep(20);
	}
	throw new Error(`timed out waiting for ${what}`);
}

/** The host as the phone holds it after applying these frames, from `start`. */
function hostAfter(start: Host, frames: Frame[]): Host {
	let host = start;
	for (const f of frames) {
		if (f.t === 'snapshot') host = f.room?.room?.host ?? null;
		if (f.t === 'delta')
			for (const d of f.d ?? [])
				if (d.type === 'room.patch' && d.patch && 'host' in d.patch) host = d.patch.host ?? null;
	}
	return host;
}

const hasMe = (f: Frame) => f.t === 'delta' && !!f.d?.some((d) => d.type === 'me.patch');

test('a host who reconnects after their hand-over invite was declined no longer holds the invite', async () => {
	const app = getApp();
	const first: Frame[] = [];
	const phone = await connect(first);
	phone.send(JSON.stringify({ t: 'hello' }));
	await until('the snapshot', () => first.some((f) => f.t === 'snapshot'));

	// Ben is in the room, as a join leaves him (an invite goes only to someone here or away).
	app.presence.connect(ben.id, app.now());
	app.presence.disconnect(ben.id, app.now());
	const sent = sendInvite(app, ana.id, ben.id);
	expect(sent.ok).toBe(true);
	await until('the invite on the host phone', () => !!hostAfter(null, first)?.invite);
	const held = hostAfter(null, first);
	const epoch = first.find((f) => f.t === 'snapshot')!.epoch!;
	const rev = Math.max(...first.map((f) => f.rev ?? 0));

	// The host's phone drops (a wifi blip), and the invitee declines meanwhile.
	const closed = new Promise<void>((resolve) => (phone.onclose = () => resolve()));
	phone.close();
	await closed;
	await until('the server to see the close', () => app.presence.sockets(ana.id) === 0);
	const inviteId = (sent as { ok: true; data: { invite: { id: string } } }).data.invite.id;
	expect(answerInvite(app, ben.id, inviteId, 'decline').ok).toBe(true);
	// Out again, so the next test's Ben opening his phone is news to the room's roster.
	app.presence.forget(ben.id);

	// Back: the phone asks for what it missed from the rev it had, naming whose room it holds (#3901), as PartyClient does.
	const second: Frame[] = [];
	const again = await connect(second);
	again.send(JSON.stringify({ t: 'hello', epoch, rev, viewer: ana.id }));
	await until('the replay or a snapshot', () => second.some((f) => f.t === 'snapshot' || hasMe(f)));
	again.close();

	// The server's own view of this socket has no invite; the phone must not either.
	expect(held?.invite).toBeDefined();
	expect(hostAfter(held, second)?.invite).toBeUndefined();
});

/** `as`'s replay of what `meanwhile` changed while it was away: the host's-view patches it adds after `me`. */
async function hostPatchesInReplay(as: string, meanwhile: () => Promise<void>): Promise<unknown[]> {
	const first: Frame[] = [];
	const phone = await connect(first, as);
	phone.send(JSON.stringify({ t: 'hello' }));
	await until('the snapshot', () => first.some((f) => f.t === 'snapshot'));
	const { epoch, rev } = first.find((f) => f.t === 'snapshot')!;
	phone.close();
	await meanwhile();
	const back: Frame[] = [];
	const again = await connect(back, as);
	again.send(JSON.stringify({ t: 'hello', epoch, rev, ...(as === 'ana' && { viewer: ana.id }) }));
	await until('the replay', () => back.some(hasMe));
	again.close();
	// The host's own view rides after `me` in the replay's last frame; a logged host change sits before it.
	const last = back.find(hasMe)!.d!;
	return last.slice(last.findIndex((d) => d.type === 'me.patch') + 1).filter((d) => d.type === 'room.patch');
}

test('#5205: the revs a phone missed come back in one frame, and a phone that missed none is told so', async () => {
	const app = getApp();
	app.rooms.releaseHost(app.activeRoomId);
	app.rooms.takeHost(app.activeRoomId, ana.id, app.now());
	const first: Frame[] = [];
	const phone = await connect(first);
	phone.send(JSON.stringify({ t: 'hello' }));
	await until('the snapshot', () => first.some((f) => f.t === 'snapshot'));
	const { epoch, rev } = first.find((f) => f.t === 'snapshot')!;
	phone.close();
	await until('the server to see the close', () => app.presence.sockets(ana.id) === 0);
	// Several revs while away: Ben in, Ana's invite to him, his decline.
	app.presence.connect(ben.id, app.now());
	app.presence.disconnect(ben.id, app.now());
	const sent = sendInvite(app, ana.id, ben.id) as { ok: true; data: { invite: { id: string } } };
	expect(answerInvite(app, ben.id, sent.data.invite.id, 'decline').ok).toBe(true);
	app.presence.forget(ben.id);
	const back: Frame[] = [];
	const again = await connect(back);
	again.send(JSON.stringify({ t: 'hello', epoch, rev, viewer: ana.id }));
	await until('the replay', () => back.some(hasMe));
	const deltas = back.filter((f) => f.t === 'delta') as (Frame & { from: number })[];
	expect(deltas).toHaveLength(1);
	expect(deltas[0]!.from).toBe(rev! + 1);
	expect(deltas[0]!.rev!).toBeGreaterThan(rev! + 1);
	// Caught up: a hello at the rev it now holds gets one empty delta there, not silence.
	const held = deltas[0]!.rev!;
	again.close();
	const third: Frame[] = [];
	const caught = await connect(third);
	caught.send(JSON.stringify({ t: 'hello', epoch, rev: held, viewer: ana.id }));
	await until('the empty delta', () => third.some((f) => f.t === 'delta' && f.rev === held && f.d?.length === 0));
	caught.close();
	app.rooms.releaseHost(app.activeRoomId);
});

test('#3961: in a room with no host, an anonymous socket gets no host patch; the host socket still gets its own', async () => {
	const app = getApp();
	app.rooms.releaseHost(app.activeRoomId);
	// Ben's phone opening moves the roster: the delta the anonymous phone missed.
	let benPhone: WebSocket | undefined;
	const benOpens = async () => {
		const frames: Frame[] = [];
		benPhone = await connect(frames, 'ben');
		benPhone.send(JSON.stringify({ t: 'hello' }));
		await until("Ben's snapshot", () => frames.some((f) => f.t === 'snapshot'));
	};
	expect(await hostPatchesInReplay('anon', benOpens)).toEqual([]);
	benPhone?.close();
	// Ana hosts, and an invite she sent is declined while she's away, as above: her replay still carries her host view.
	app.rooms.takeHost(app.activeRoomId, ana.id, app.now());
	const declined = async () => {
		const sent = sendInvite(app, ana.id, ben.id) as { ok: true; data: { invite: { id: string } } };
		expect(answerInvite(app, ben.id, sent.data.invite.id, 'decline').ok).toBe(true);
	};
	expect((await hostPatchesInReplay('ana', declined)).length).toBe(1);
});
