// #3808 review: a phone's own socket op, on the real room channel. A line.remove of One more song's turn settles it
// onto the next waiting turn, and an op that throws part-way is rejected to its sender while every screen is resynced.
import { afterAll, afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { QueueEntry } from '$lib/contract';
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

type Frame = { t: string; opId?: string; code?: string };
const app = getApp();
const room = createRoomChannel(app, createTvChannel(app));
beforeAll(() => room.bind({} as never));

const spies: { mockRestore(): void }[] = [];
afterEach(() => spies.splice(0).forEach((s) => s.mockRestore()));

/** A phone socket joined to the room, with every frame it is sent. */
function phone(name: string, slot: 1 | 2) {
	const singer = app.singers.create(name, slot, app.now(), app.activeRoomId);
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
});

test('an op that throws part-way is rejected to its sender, and every screen is sent the room as it now is', () => {
	const { maya, theo } = line();
	app.rooms.setEndAfter(app.activeRoomId, null);
	room.flushTo(theo.ws);
	const heard = theo.frames.length;
	const err = spyOn(console, 'error').mockImplementation(() => {});
	spies.push(err);
	// The op's first write lands, then the room's next write fails: memory keeps the half-change.
	const apply = app.state.applyQueueOp.bind(app.state);
	const op = spyOn(app.state, 'applyQueueOp').mockImplementation((queueOp) => {
		apply(queueOp);
		throw new Error('SQLITE_BUSY: database is locked');
	});
	spies.push(op);
	expect(() => room.envelope(maya.ws, remove('op-2', 'e-1'), room.depsFor(maya.ws))).not.toThrow();
	expect(maya.frames).toContainEqual(expect.objectContaining({ t: 'reject', opId: 'op-2', code: 'internal' }));
	room.flushTo(theo.ws);
	// The op never reached its own publish, so this delta is the resync's: Theo is told the line changed.
	expect(app.state.entries.map((e) => e.id)).toEqual(['e-2']);
	expect(theo.frames.slice(heard).filter((f) => f.t === 'delta').length).toBeGreaterThan(0);
	expect(err.mock.calls.flat().map(String).join('\n')).toContain('SQLITE_BUSY');
});
