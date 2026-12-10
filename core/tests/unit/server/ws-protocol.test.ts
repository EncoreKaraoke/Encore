// D-01 over a real core (API-04, API-05): hello is answered with a snapshot, nothing, or the missed deltas; hb with hb;
// a signed-out role=admin is refused at the upgrade (D-45). No build needed: the hub answers these itself.
import { test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ServerFrame } from '$lib/contract/socket';
import { startCore, type Core } from '../../playwright/world/core';

let core: Core;
let mediaDir: string;

beforeAll(async () => {
	mediaDir = mkdtempSync(join(tmpdir(), 'enc-media-'));
	core = await startCore({ mediaDir });
}, 60_000);

afterAll(async () => {
	await core?.stop();
	rmSync(mediaDir, { recursive: true, force: true });
});

const settle = () => new Promise((r) => setTimeout(r, 200));

async function open(role = 'phone'): Promise<{ ws: WebSocket; frames: ServerFrame[]; closed: Promise<number> }> {
	const ws = new WebSocket(`${core.baseURL.replace(/^http/, 'ws')}/ws?role=${role}`);
	const frames: ServerFrame[] = [];
	ws.onmessage = (m) => frames.push(JSON.parse(String(m.data)));
	const closed = new Promise<number>((resolve) => (ws.onclose = (e) => resolve(e.code)));
	await new Promise((resolve, reject) => {
		ws.onopen = resolve;
		ws.onerror = reject;
	});
	return { ws, frames, closed };
}

test('ENC-API-070 AC2: a 5th cookieless screen receives a snapshot with status too-many, and is not closed', async () => {
	const first = await Promise.all([0, 1, 2, 3].map(() => open('tv')));
	await settle();
	const fifth = await open('tv');
	await settle();
	const snap = fifth.frames.find((f) => f.t === 'snapshot');
	expect(snap && 'screen' in snap.room ? snap.room.screen.status : null).toBe('too-many');
	expect(fifth.ws.readyState).toBe(WebSocket.OPEN);
	// It joined nothing: what it sends is dropped, so a hello gets no second snapshot.
	fifth.ws.send(JSON.stringify({ t: 'hello' }));
	await settle();
	expect(fifth.frames.filter((f) => f.t === 'snapshot')).toHaveLength(1);
	for (const s of [...first, fifth]) s.ws.close();
});

async function hello(frame: object) {
	const s = await open();
	s.ws.send(JSON.stringify(frame));
	await settle();
	s.ws.close();
	return s.frames;
}

test('a first hello gets one RoomSnapshot, and nothing rides beside it', async () => {
	const frames = await hello({ t: 'hello' });
	expect(frames).toHaveLength(1);
	const snap = frames[0]!;
	if (snap.t !== 'snapshot' || !('me' in snap.room)) throw new Error(`not a RoomSnapshot: ${JSON.stringify(snap)}`);
	expect(snap.epoch).toMatch(/^[0-9a-f-]{36}$/);
	expect(Object.keys(snap.room).sort()).toEqual(
		['cheers', 'me', 'now', 'people', 'recap', 'room', 'songs', 'turns', 'tv'].sort()
	);
	expect(snap.room.me.singerId).toBe('');
	// The old stores' `legacy` events went with the old wire (#2177). `build` rides only when this checkout has a
	// build for core to serve (#4133, `servedBuild`), as after `bun run build` (#4266).
	const { build, ...rest } = snap;
	if (build !== undefined) expect(build).toMatch(/\S/);
	expect(Object.keys(rest).sort()).toEqual(['epoch', 'rev', 'room', 't']);
});

/** #5205: "nothing missed", said as one empty delta at the rev held, so a phone knows it has caught up. */
const nothing = (f: { epoch: string; rev: number }) => [
	{ t: 'delta' as const, epoch: f.epoch, from: f.rev, rev: f.rev, d: [] }
];

test('AC2: an old epoch gets a whole snapshot; the current epoch and rev get nothing new', async () => {
	const [first] = await hello({ t: 'hello' });
	if (first?.t !== 'snapshot') throw new Error('no snapshot');
	expect((await hello({ t: 'hello', epoch: 'from-a-previous-run', rev: first.rev }))[0]?.t).toBe('snapshot');
	expect(await hello({ t: 'hello', epoch: first.epoch, rev: first.rev })).toEqual(nothing(first));
});

test("#3901: a current epoch and rev held for another singer get this socket's room whole, not nothing", async () => {
	const [first] = await hello({ t: 'hello' });
	if (first?.t !== 'snapshot') throw new Error('no snapshot');
	// This socket has no singer; the phone says it holds Sam's room (it joined, or another tab's session changed it).
	const frames = await hello({ t: 'hello', epoch: first.epoch, rev: first.rev, viewer: 'sam' });
	expect(frames.map((f) => f.t)).toEqual(['snapshot']);
	expect(await hello({ t: 'hello', epoch: first.epoch, rev: first.rev, viewer: '' })).toEqual(nothing(first));
});

test('AC4: a heartbeat is answered with hb, never a resync', async () => {
	const s = await open();
	for (let i = 0; i < 3; i++) s.ws.send(JSON.stringify({ t: 'hb' }));
	await settle();
	s.ws.close();
	expect(s.frames).toEqual([{ t: 'hb' }, { t: 'hb' }, { t: 'hb' }]);
});

test("#3586: a heartbeat with t0 is answered with it and core's wall clock, so a phone can time the playhead", async () => {
	const s = await open();
	const before = Date.now();
	s.ws.send(JSON.stringify({ t: 'hb', t0: 42 }));
	await settle();
	s.ws.close();
	expect(s.frames).toEqual([{ t: 'hb', t0: 42, at: expect.any(Number) }]);
	expect((s.frames[0] as { at: number }).at).toBeGreaterThanOrEqual(before);
});

test('a resync is answered with a snapshot, and back-to-back asks are paced to one per second', async () => {
	const s = await open();
	for (let i = 0; i < 5; i++) s.ws.send(JSON.stringify({ t: 'resync' }));
	await settle();
	expect(s.frames.map((f) => f.t)).toEqual(['snapshot']);
	await new Promise((r) => setTimeout(r, 1000));
	s.ws.close();
	expect(s.frames.map((f) => f.t)).toEqual(['snapshot', 'snapshot']);
});

test('repeated hellos on one socket are paced too: one answer, then one trailing answer a second later', async () => {
	const s = await open();
	for (let i = 0; i < 5; i++) s.ws.send(JSON.stringify({ t: 'hello' }));
	await settle();
	expect(s.frames.map((f) => f.t)).toEqual(['snapshot']);
	await new Promise((r) => setTimeout(r, 1000));
	s.ws.close();
	expect(s.frames.map((f) => f.t)).toEqual(['snapshot', 'snapshot']);
});

test('a malformed envelope frame is refused; a cmd with an opId gets its reject', async () => {
	const frames = await hello({ t: 'hello', epoch: 7 });
	expect(frames).toEqual([]);
	const cmd = await hello({ t: 'cmd', opId: 'op-1', op: { op: 'nope' } });
	expect(cmd).toEqual([{ t: 'reject', opId: 'op-1', code: 'bad_request' }]);
});

test("ENC-API-030 AC3: a react op with an unknown kind (today's `sparkles`) is rejected with bad_request", async () => {
	const op = { op: 'react', turnId: 't1', kind: 'sparkles' };
	expect(await hello({ t: 'cmd', opId: 'op-2', op })).toEqual([{ t: 'reject', opId: 'op-2', code: 'bad_request' }]);
	// A known kind gets past the guard; a spectator is not in the room.
	const clap = await hello({ t: 'cmd', opId: 'op-3', op: { ...op, kind: 'clap' } });
	expect(clap).toEqual([{ t: 'reject', opId: 'op-3', code: 'not_joined' }]);
});

test('ENC-API-020: a line cmd reaches the hub (a spectator is not_joined), D-37 step-out too', async () => {
	const remove = await hello({ t: 'cmd', opId: 'op-4', op: { op: 'line.remove', turnId: 't1' } });
	expect(remove).toEqual([{ t: 'reject', opId: 'op-4', code: 'not_joined' }]);
	expect(await hello({ t: 'cmd', opId: 'op-5', op: { op: 'line.step-out' } })).toEqual([
		{ t: 'reject', opId: 'op-5', code: 'not_joined' }
	]);
});

test('ENC-API-021: line.undo reaches the undo path; a spectator is not_joined, a malformed token bad_request', async () => {
	const undo = {
		id: 'forged',
		kind: 'remove',
		turnId: 't1',
		before: { prevId: null, nextId: null },
		epochNowTurnId: null,
		expiresAt: '2099-01-01T00:00:00.000Z'
	};
	expect(await hello({ t: 'cmd', opId: 'op-6', op: { op: 'line.undo', undo } })).toEqual([
		{ t: 'reject', opId: 'op-6', code: 'not_joined' }
	]);
	expect(await hello({ t: 'cmd', opId: 'op-7', op: { op: 'line.undo', undo: { ...undo, kind: 'nope' } } })).toEqual([
		{ t: 'reject', opId: 'op-7', code: 'bad_request' }
	]);
});

test('ENC-API-025: a playback op reaches the playback path (a spectator is not_joined); a bad one is bad_request', async () => {
	expect(await hello({ t: 'cmd', opId: 'op-8', op: { op: 'play.skip', turnId: 't1' } })).toEqual([
		{ t: 'reject', opId: 'op-8', code: 'not_joined' }
	]);
	expect(await hello({ t: 'cmd', opId: 'op-9', op: { op: 'play.seek', turnId: 't1', toSec: -1 } })).toEqual([
		{ t: 'reject', opId: 'op-9', code: 'bad_request' }
	]);
});

test('the old `player:command` frame is gone: it changes nothing and gets no answer', async () => {
	expect(await hello({ type: 'player:command', command: { cmd: 'pause' } })).toEqual([]);
});

test('the old `room:react` frame is gone: it changes nothing and gets no answer', async () => {
	expect(await hello({ type: 'room:react', kind: 'clap' })).toEqual([]);
});

test('ENC-API-092 AC1: a signed-out socket asking for role=admin is refused at the upgrade with 401', async () => {
	const res = await fetch(`${core.baseURL}/ws?role=admin`, {
		headers: {
			connection: 'Upgrade',
			upgrade: 'websocket',
			'sec-websocket-version': '13',
			'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ=='
		}
	});
	expect(res.status).toBe(401);
	// A planted cookie that names no session is no session.
	const planted = await fetch(`${core.baseURL}/ws?role=admin`, {
		headers: {
			connection: 'Upgrade',
			upgrade: 'websocket',
			'sec-websocket-version': '13',
			'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
			cookie: 'encore_admin=forged; encore_device=forged'
		}
	});
	expect(planted.status).toBe(401);
	await expect(open('admin')).rejects.toBeDefined();
});

test('#4664: an unknown role is refused at the upgrade with 400, not opened as a phone', async () => {
	const res = await fetch(`${core.baseURL}/ws?role=probe`, {
		headers: {
			connection: 'Upgrade',
			upgrade: 'websocket',
			'sec-websocket-version': '13',
			'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ=='
		}
	});
	expect(res.status).toBe(400);
	await expect(open('probe')).rejects.toBeDefined();
	// No role is still a phone.
	const none = new WebSocket(`${core.baseURL.replace(/^http/, 'ws')}/ws`);
	await new Promise<void>((resolve, reject) => {
		none.onopen = () => resolve();
		none.onerror = () => reject(new Error('no-role socket refused'));
	});
	none.close();
});
