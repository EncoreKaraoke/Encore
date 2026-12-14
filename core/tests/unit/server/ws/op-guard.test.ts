// #3808 review: a phone's own socket op, on the real room channel. A line.remove of One more song's turn settles it
// onto the next waiting turn, and an op that throws part-way is rejected to its sender and rolled back.
import { afterAll, afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EMPTY_SONG_PROFILE, type QueueEntry } from '$lib/contract';
import type { Ws } from '$lib/server/ws/socket-data';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-opguard-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();
afterAll(() => {
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');

type Frame = { t: string; opId?: string; code?: string; rev?: number };
const app = getApp();
const room = createRoomChannel(app, createTvChannel(app));
beforeAll(() => room.bind({} as never));
// The rows the turns name, so the write-behind flush lands instead of retrying into later files (#5648).
for (const id of ['m-e-1', 'm-e-2'])
	app.media.upsert({
		id,
		source: 'youtube',
		sourceRef: id,
		title: id,
		durationSec: 120,
		stemStatus: 'ready',
		lyricsStatus: 'ready',
		songProfile: EMPTY_SONG_PROFILE
	});

const spies: { mockRestore(): void }[] = [];
afterEach(() => spies.splice(0).forEach((s) => s.mockRestore()));

/** A phone socket joined to the room, with every frame it is sent. */
function phone(name: string, slot: 1 | 2) {
	return socketOf(app.singers.create(name, slot, app.now(), app.activeRoomId));
}

/** A socket of `singer`'s own: a second one is the same phone back after a drop. */
function socketOf(singer: ReturnType<typeof app.singers.create>) {
	const frames: Frame[] = [];
	const ws = {
		data: { role: 'phone', singerId: singer.id, sessionToken: singer.sessionToken, roomId: app.activeRoomId },
		subscribe() {},
		isSubscribed: () => true,
		send: (raw: string) => void frames.push(JSON.parse(raw) as Frame)
	} as unknown as Ws;
	room.open(ws);
	room.join(ws);
	room.envelope(ws, { t: 'resync' }, room.depsFor(ws));
	return { ws, singer, frames };
}

/** Maya's turn `e-1`, then Theo's `e-2`, and One more song on Maya's. */
function line() {
	const maya = phone('Maya', 1);
	const theo = phone('Theo', 2);
	const entry = (id: string, singerId: string, seq: number): QueueEntry => ({
		id,
		mediaId: `m-${id}`,
		singerId,
		status: 'queued',
		rotationSeq: seq,
		addedAt: seq + 1
	});
	app.state.hydrate([entry('e-1', maya.singer.id, 0), entry('e-2', theo.singer.id, 1)], null);
	app.rooms.setEndAfter(app.activeRoomId, { turnId: 'e-1', bySingerId: maya.singer.id, at: app.now() });
	return { maya, theo };
}
const remove = (opId: string, turnId: string) => ({ t: 'cmd', opId, op: { op: 'line.remove', turnId } });

test("a phone's own line.remove of One more song's turn hands it to the next waiting turn", () => {
	const { maya } = line();
	room.envelope(maya.ws, remove('op-1', 'e-1'), room.depsFor(maya.ws));
	expect(app.state.entries.map((e) => e.id)).toEqual(['e-2']);
	expect(app.rooms.endAfter(app.activeRoomId)?.turnId).toBe('e-2');
	expect(() => app.state.flushNow()).not.toThrow();
});

test("#4664: a phone's flood of cmd frames hears rate_limited past its burst, and another phone's op still lands", () => {
	const ana = phone('Ana', 1);
	const bo = phone('Bo', 2);
	for (let i = 0; i < 150; i++) room.envelope(ana.ws, remove(`flood-${i}`, 'gone'), room.depsFor(ana.ws));
	const answers = ana.frames.filter((f) => f.opId?.startsWith('flood-'));
	expect(answers).toHaveLength(150);
	// The first 100 are each answered on their own merits; the bucket refills one per 100 ms, far slower than this loop.
	expect(answers.slice(0, 100).some((f) => f.code === 'rate_limited')).toBe(false);
	expect(answers.filter((f) => f.code === 'rate_limited').length).toBeGreaterThan(40);
	room.envelope(bo.ws, remove('bo-1', 'gone'), room.depsFor(bo.ws));
	expect(bo.frames.find((f) => f.opId === 'bo-1')?.code).not.toBe('rate_limited');
});

test('#4664: a resend of an op already acked is answered from the memo, past the burst, and takes no token', () => {
	const { maya } = line();
	app.rooms.setEndAfter(app.activeRoomId, null);
	room.envelope(maya.ws, remove('kept-1', 'e-2'), room.depsFor(maya.ws));
	const first = maya.frames.find((f) => f.opId === 'kept-1');
	expect(first?.t).toBe('ack');
	// Maya's burst spent on ops of her own.
	for (let i = 0; i < 120; i++) room.envelope(maya.ws, remove(`spend-${i}`, 'gone'), room.depsFor(maya.ws));
	expect(maya.frames.some((f) => f.opId?.startsWith('spend-') && f.code === 'rate_limited')).toBe(true);
	// A reconnect's replay of the applied op still gets its first ack back, not rate_limited.
	const before = maya.frames.length;
	room.envelope(maya.ws, remove('kept-1', 'e-2'), room.depsFor(maya.ws));
	expect(maya.frames.slice(before)).toEqual([first!]);
});

test("#5204: an op resent on the singer's next socket is applied once, and answered with its first ack, Undo and all", () => {
	const { maya } = line();
	app.rooms.setEndAfter(app.activeRoomId, null);
	room.envelope(maya.ws, remove('lost-1', 'e-1'), room.depsFor(maya.ws));
	const first = maya.frames.find((f) => f.opId === 'lost-1');
	expect(first?.t).toBe('ack');
	expect(first).toHaveProperty('undo');
	// That socket dropped before the ack reached the phone; the next one resends the op with its opId.
	const back = socketOf(maya.singer);
	const order = app.state.entries.map((e) => e.id);
	room.envelope(back.ws, remove('lost-1', 'e-1'), room.depsFor(back.ws));
	expect(app.state.entries.map((e) => e.id)).toEqual(order);
	expect(back.frames.filter((f) => f.opId === 'lost-1')).toEqual([first!]);
});

test("an opId names one singer's own op: another phone's op of the same id is applied and acked on its own", () => {
	const { maya, theo } = line();
	app.rooms.setEndAfter(app.activeRoomId, null);
	room.envelope(maya.ws, remove('same-id', 'e-1'), room.depsFor(maya.ws));
	const mayas = maya.frames.find((f) => f.opId === 'same-id');
	expect(mayas?.t).toBe('ack');
	// The ledger too: Maya's op is applied for Maya alone.
	expect(room.depsFor(maya.ws).hasOp?.('same-id')).toBe(true);
	expect(room.depsFor(theo.ws).hasOp?.('same-id')).toBe(false);
	room.envelope(theo.ws, remove('same-id', 'e-2'), room.depsFor(theo.ws));
	// Theo's own remove ran: not Maya's answer sent back, and not "applied already".
	expect(app.state.entries.map((e) => e.id)).toEqual([]);
	const theos = theo.frames.find((f) => f.opId === 'same-id');
	expect(theos?.t).toBe('ack');
	expect(theos!.rev!).toBeGreaterThan(mayas!.rev!);
});

test("a react's resend gets its first ack back, not a second count or a cooldown", () => {
	// Theo's `e-2` is on stage; Maya, in the room, claps for it.
	const { maya } = line();
	app.rooms.setEndAfter(app.activeRoomId, null);
	app.state.setPlayback({ currentEntryId: 'e-2', isPlaying: true, positionSec: 5 });
	try {
		const clap = { t: 'cmd', opId: 'clap-1', op: { op: 'react', turnId: 'e-2', kind: 'clap' } };
		room.envelope(maya.ws, clap, room.depsFor(maya.ws));
		const first = maya.frames.find((f) => f.opId === 'clap-1');
		expect(first?.t).toBe('ack');
		const before = maya.frames.length;
		room.envelope(maya.ws, clap, room.depsFor(maya.ws));
		expect(maya.frames.slice(before).filter((f) => f.opId === 'clap-1')).toEqual([first!]);
	} finally {
		app.state.setPlayback({ currentEntryId: null, isPlaying: false, positionSec: 0 });
	}
});

test('an op that throws part-way is rejected to its sender, rolled back, and no screen hears of it', () => {
	const { maya, theo } = line();
	app.rooms.setEndAfter(app.activeRoomId, null);
	room.flushTo(theo.ws);
	const heard = theo.frames.length;
	const err = spyOn(console, 'error').mockImplementation(() => {});
	spies.push(err);
	// The op's change is made in memory, then the room's next write fails part-way.
	const apply = app.state.applyQueueOp.bind(app.state);
	const op = spyOn(app.state, 'applyQueueOp').mockImplementation((queueOp) => {
		apply(queueOp);
		throw new Error('SQLITE_BUSY: database is locked');
	});
	spies.push(op);
	expect(() => room.envelope(maya.ws, remove('op-2', 'e-1'), room.depsFor(maya.ws))).not.toThrow();
	expect(maya.frames).toContainEqual(expect.objectContaining({ t: 'reject', opId: 'op-2', code: 'internal' }));
	room.flushTo(theo.ws);
	// #5428 slice 6: the half-change is rolled back with the transaction, so the line is as it was, and with
	// nothing changed Theo is sent nothing: no resync to unlearn it.
	expect(app.state.entries.map((e) => e.id)).toEqual(['e-1', 'e-2']);
	expect(theo.frames.slice(heard).filter((f) => f.t === 'delta')).toEqual([]);
	expect(maya.frames.some((f) => f.opId === 'op-2' && f.t === 'ack')).toBe(false);
	expect(err.mock.calls.flat().map(String).join('\n')).toContain('SQLITE_BUSY');
});
