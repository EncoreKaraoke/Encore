// #5852: room-view.ts on its own. A broadcast's facts read each song's failed-tonight once, however many sockets ask
// (#2315), and a phone let through the fixture end hold is sent the room again: in `createRoomView`, and on the real
// room channel, whose broadcast moves the ring on.
import { afterAll, afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Cheers } from '$lib/contract/state';
import type { RoomViewRoom } from '$lib/server/ws/room-view';
import type { Ws } from '$lib/server/ws/socket-data';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-roomview-'));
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
const { createRoomView } = await import('$lib/server/ws/room-view');

const app = getApp();
const tv = createTvChannel(app);
const room = createRoomChannel(app, tv);
beforeAll(() => room.bind({} as never));

const spies: { mockRestore(): void }[] = [];
afterEach(() => spies.splice(0).forEach((s) => s.mockRestore()));

/** `createRoomView` alone, its broadcast counted. */
function view() {
	let broadcasts = 0;
	const presence = {
		membership: () => ({ here: [], away: [] }),
		calling: () => null,
		sockets: new Set<Ws>()
	} as unknown as RoomViewRoom['presence'];
	const v = createRoomView({
		app,
		tv,
		presence,
		broadcast: () => void (broadcasts += 1),
		cheersNow: () => ({}) as Cheers,
		sentCheers: () => [],
		liveSteps: () => []
	});
	return { ...v, broadcasts: () => broadcasts };
}

type Frame = { t: string; rev?: number };
/** A phone socket on the real room channel, with every frame it is sent. */
function phone(name: string) {
	const singer = app.singers.create(name, 1, app.now(), app.activeRoomId);
	const frames: Frame[] = [];
	const ws = {
		data: { role: 'phone', singerId: singer.id, sessionToken: singer.sessionToken, roomId: app.activeRoomId },
		subscribe() {},
		isSubscribed: () => true,
		send: (raw: string) => void frames.push(JSON.parse(raw) as Frame)
	} as unknown as Ws;
	room.open(ws);
	room.join(ws);
	return { ws, singer, frames };
}

test("one broadcast's facts read each song's failed-tonight once, and the next broadcast reads it again", () => {
	const v = view();
	const reads = spyOn(app.jobs, 'songFailed').mockImplementation((id) => id === 'm-bad');
	spies.push(reads);
	const songFailed = v.roomFacts().songFailed!;
	expect(songFailed('m-bad')).toBe(true);
	expect(songFailed('m-bad')).toBe(true);
	expect(songFailed('m-ok')).toBe(false);
	expect(songFailed('m-ok')).toBe(false);
	expect(reads).toHaveBeenCalledTimes(2);
	// A song that failed since the last broadcast shows in the next one's facts.
	reads.mockImplementation(() => true);
	expect(v.roomFacts().songFailed!('m-ok')).toBe(true);
	expect(reads).toHaveBeenCalledTimes(3);
});

test("until the room's TV says whether it can key, the facts read that it can", () => {
	const v = view();
	const said = spyOn(tv, 'canKey');
	spies.push(said);
	said.mockReturnValue(undefined);
	expect(v.roomFacts().canKey).toBe(true);
	said.mockReturnValue(false);
	expect(v.roomFacts().canKey).toBe(false);
});

test('a phone let through the end hold is broadcast to once; one never held is not', () => {
	const v = view();
	const ws = { data: { role: 'phone', singerId: 's-held' } } as unknown as Ws;
	v.holdEnd('s-held', true);
	expect(v.holdsEnd(ws)).toBe(true);
	expect(v.broadcasts()).toBe(0);
	v.holdEnd('s-held', false);
	expect(v.holdsEnd(ws)).toBe(false);
	expect(v.broadcasts()).toBe(1);
	// Let through again, or never held: nothing it missed, so no broadcast.
	v.holdEnd('s-held', false);
	v.holdEnd('s-other', false);
	expect(v.broadcasts()).toBe(1);
});

test('on the real room channel, letting a held phone through broadcasts the room', () => {
	const p = phone('Maya');
	room.envelope(p.ws, { t: 'resync' }, room.depsFor(p.ws));
	app.outbox!.holdEnd(p.singer.id, true);
	// A broadcast reads the room's facts once, the setup checks among them (#2315).
	const reads = spyOn(app.checks, 'list');
	spies.push(reads);
	app.outbox!.holdEnd(p.singer.id, true);
	expect(reads).not.toHaveBeenCalled();
	app.outbox!.holdEnd(p.singer.id, false);
	expect(reads).toHaveBeenCalled();
});
