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

type Frame = { t?: string; room?: { now?: { positionSec: number } | null } };

/** Each time this screen was told whether it is the seat, as the new TV reads it (`isSeat`). */
const seatings = (frames: unknown[]) =>
	frames
		.map(tvScreenIn)
		.filter((s) => s !== undefined)
		.map(isSeat);

/** A cookie in the shape GET /tv mints; the socket test needs no build, so it does not fetch the page. */
const screen = (c: string) => `encore_tv=${c.repeat(32)}`;

async function open(role: string, cookie?: string): Promise<{ ws: WebSocket; frames: Frame[] }> {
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

// Past the frame coalescer's 250 ms window, so a screen's `tv.status` delta has arrived.
const settle = () => new Promise((r) => setTimeout(r, 400));

async function sendFrom(role: string, frame: object, cookie?: string): Promise<void> {
	const { ws } = await open(role, cookie);
	ws.send(JSON.stringify(frame));
	await settle();
	ws.close();
}

/** The playhead a fresh client is handed on hello. */
async function syncedPosition(): Promise<number> {
	const { ws, frames } = await open('phone');
	ws.send(JSON.stringify({ t: 'hello' }));
	await settle();
	ws.close();
	const now = frames.find((f) => f.t === 'snapshot')?.room?.now;
	if (!now) throw new Error(`no song on stage in the hello snapshot; got ${frames.map((f) => f.t).join(',')}`);
	return now.positionSec;
}

test('tv:telemetry is honoured only from the TV seat: not a phone, not a cookieless TV, not a copy', async () => {
	const seat = await open('tv', screen('A'));
	seat.ws.send(HELLO);
	await settle();
	const frame = { type: 'tv:telemetry', status: 'playing', positionSec: 42 };
	await sendFrom('phone', frame);
	await sendFrom('tv', frame);
	await sendFrom('tv', frame, screen('B'));
	expect(await syncedPosition()).toBe(0);

	// Non-vacuous: the same frame from the seat does move the playhead.
	seat.ws.send(JSON.stringify(frame));
	await settle();
	expect(await syncedPosition()).toBe(42);
	expect(seatings(seat.frames)).toEqual([true]);

	// "Make this the TV": the copy takes the seat, the old holder is told, and only the new seat is honoured.
	const copy = await open('tv', screen('B'));
	copy.ws.send(HELLO);
	await settle();
	copy.ws.send(JSON.stringify({ type: 'tv:claim' }));
	await settle();
	expect(seatings(copy.frames)).toEqual([false, true]);
	expect(seatings(seat.frames).at(-1)).toBe(false);
	seat.ws.send(JSON.stringify({ ...frame, positionSec: 7 }));
	await settle();
	expect(await syncedPosition()).toBe(42);
	copy.ws.send(JSON.stringify({ ...frame, positionSec: 9 }));
	await settle();
	expect(await syncedPosition()).toBe(9);
	// D-02: the room has no host, so nothing is locked and B's tap named it the room's TV. Its tab closes: the room has
	// no TV on line now, and A, a copy, does not take the seat back by itself.
	copy.ws.close();
	await settle();
	expect(seatings(seat.frames).at(-1)).toBe(false);
	seat.ws.send(JSON.stringify({ ...frame, positionSec: 11 }));
	await settle();
	expect(await syncedPosition()).toBe(9);
	seat.ws.close();
}, 20_000);
