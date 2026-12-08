// server.ts's tv:telemetry arm, driven over a real core: server.ts is the Bun.serve entry with no unit harness,
// so the only honest test of who may send a frame is a live socket. No build needed: hello is answered by the
// WS hub itself, not a SvelteKit route.
//   BE-07: a phone-app socket, even an un-joined one, could drive the playhead and (with `ended`) skip the singer.
//   Proposal 10: so could ANY /ws?role=tv. Only the room's TV seat (a screen with an `encore_tv` cookie) is honoured.
import { test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';
import { DB_FILE } from '$lib/server/db/index';
import { startCore, type Core } from '../../playwright/world/core';
import { HELLO, isSeat, tvScreenIn } from '../../playwright/world/frames';

let core: Core;
let mediaDir: string;

beforeAll(async () => {
	mediaDir = mkdtempSync(join(tmpdir(), 'enc-media-'));
	// File-backed, so a turn written between two boots is there for the second.
	core = await startCore({ mediaDir, env: { ENCORE_EPHEMERAL: '0' } });
	// A turn on stage, so the playhead is on the snapshot (`now.positionSec`): written between two boots, as no
	// socket or route can put a song on stage without a made one.
	await core.restart(() => {
		const db = new Database(join(core.dataDir, DB_FILE));
		const { id } = db.query('SELECT id FROM rooms LIMIT 1').get() as { id: string };
		db.run(
			"INSERT INTO queue_entries (id, media_id, singer_id, status, rotation_seq, added_at, room_id) VALUES ('e1', 'm1', 's1', 'playing', 0, 1, ?)",
			[id]
		);
		db.run('INSERT OR REPLACE INTO playback_state (room_id, current_entry_id) VALUES (?, ?)', [id, 'e1']);
		db.close();
	});
}, 90_000);

afterAll(async () => {
	await core?.stop();
	rmSync(mediaDir, { recursive: true, force: true });
});

type Frame = { t?: string; t0?: number; room?: { now?: { positionSec: number } | null } };
interface Client {
	ws: WebSocket;
	frames: Frame[];
}

/** Waits for what the core sends, not for a guess at how long it takes: the deadline only names a hang. */
async function until(ok: () => boolean, what: string, ms = 10_000): Promise<void> {
	const deadline = Date.now() + ms;
	while (!ok()) {
		if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
		await Bun.sleep(5);
	}
}

/** Each time this screen was told whether it is the seat, as the new TV reads it (`isSeat`). */
const seatings = (frames: unknown[]) =>
	frames
		.map(tvScreenIn)
		.filter((s) => s !== undefined)
		.map(isSeat);

/** A cookie in the shape GET /tv mints; the socket test needs no build, so it does not fetch the page. */
const screen = (c: string) => `encore_tv=${c.repeat(32)}`;

async function open(role: string, cookie?: string): Promise<Client> {
	const url = `${core.baseURL.replace(/^http/, 'ws')}/ws?role=${role}`;
	// Bun's WebSocket takes request headers; the DOM type does not know it.
	const ws = new WebSocket(url, cookie ? ({ headers: { cookie } } as unknown as string[]) : undefined);
	const frames: Frame[] = [];
	ws.onmessage = (m) => frames.push(JSON.parse(String(m.data)));
	await new Promise((resolve, reject) => {
		ws.onopen = resolve;
		ws.onerror = reject;
	});
	return { ws, frames };
}

let beat = 0;
/** Once the core has handled every frame this socket sent before now: it answers a socket's `hb` at once, in order. */
async function handled(c: Client): Promise<void> {
	const t0 = ++beat;
	c.ws.send(JSON.stringify({ t: 'hb', t0 }));
	await until(() => c.frames.some((f) => f.t === 'hb' && f.t0 === t0), `the answer to hb ${t0}`);
}

/** Whether this screen holds the seat now, from a snapshot it asks for: a delta still in its window is not waited on. */
async function seatedNow(c: Client): Promise<boolean | undefined> {
	const from = c.frames.length;
	c.ws.send(JSON.stringify({ t: 'resync' }));
	await until(() => c.frames.slice(from).some((f) => f.t === 'snapshot'), 'a resync snapshot');
	return seatings(c.frames.slice(from)).at(-1);
}

async function sendFrom(role: string, frame: object, cookie?: string): Promise<void> {
	const c = await open(role, cookie);
	c.ws.send(JSON.stringify(frame));
	await handled(c);
	c.ws.close();
}

/** The playhead a fresh client is handed on hello. */
async function syncedPosition(): Promise<number> {
	const { ws, frames } = await open('phone');
	ws.send(JSON.stringify({ t: 'hello' }));
	await until(() => frames.some((f) => f.t === 'snapshot'), 'the hello snapshot');
	ws.close();
	const now = frames.find((f) => f.t === 'snapshot')?.room?.now;
	if (!now) throw new Error(`no song on stage in the hello snapshot; got ${frames.map((f) => f.t).join(',')}`);
	return now.positionSec;
}

test('tv:telemetry is honoured only from the TV seat: not a phone, not a cookieless TV, not a copy', async () => {
	const seat = await open('tv', screen('A'));
	seat.ws.send(HELLO);
	await until(() => seatings(seat.frames).length > 0, "the seat's hello snapshot");
	const frame = { type: 'tv:telemetry', status: 'playing', positionSec: 42 };
	await sendFrom('phone', frame);
	await sendFrom('tv', frame);
	await sendFrom('tv', frame, screen('B'));
	expect(await syncedPosition()).toBe(0);

	// Non-vacuous: the same frame from the seat does move the playhead.
	seat.ws.send(JSON.stringify(frame));
	await handled(seat);
	expect(await syncedPosition()).toBe(42);
	expect(seatings(seat.frames)).toEqual([true]);

	// "Make this the TV": the copy takes the seat, the old holder is told, and only the new seat is honoured.
	const copy = await open('tv', screen('B'));
	copy.ws.send(HELLO);
	await until(() => seatings(copy.frames).length > 0, "the copy's hello snapshot");
	copy.ws.send(JSON.stringify({ type: 'tv:claim' }));
	// Both are told in a coalesced `tv.status` delta, so each is waited for, however long the window runs late.
	await until(() => seatings(copy.frames).length > 1, 'the copy told it holds the seat');
	expect(seatings(copy.frames)).toEqual([false, true]);
	await until(() => seatings(seat.frames).at(-1) === false, 'the old seat told it lost the seat');
	seat.ws.send(JSON.stringify({ ...frame, positionSec: 7 }));
	await handled(seat);
	expect(await syncedPosition()).toBe(42);
	copy.ws.send(JSON.stringify({ ...frame, positionSec: 9 }));
	await handled(copy);
	expect(await syncedPosition()).toBe(9);
	// D-02: the room has no host, so nothing is locked and B's tap named it the room's TV. Its tab closes: the room has
	// no TV on line now, and A, a copy, does not take the seat back by itself.
	const gone = new Promise((resolve) => (copy.ws.onclose = resolve));
	copy.ws.close();
	await gone;
	expect(await seatedNow(seat)).toBe(false);
	seat.ws.send(JSON.stringify({ ...frame, positionSec: 11 }));
	await handled(seat);
	expect(await syncedPosition()).toBe(9);
	seat.ws.close();
}, 60_000);
