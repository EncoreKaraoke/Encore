import { afterAll, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ClientEvent } from '$lib/contract';
import type { HubDeps } from '$lib/server/realtime/hub';
import type { Ws } from '$lib/server/ws/socket-data';
import { clockFrame, pongFrame } from '$lib/server/realtime/tv-clock';

// The TV channel reads the room through getApp(), which opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-tv-clock-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();
const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
afterAll(() => {
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

const playing = { currentEntryId: 'e1', isPlaying: true };

it("clockFrame relays a playing report on the current song, stamped with core's time", () => {
	expect(clockFrame({ status: 'playing', positionSec: 12.5, entryId: 'e1' }, playing, 1000)).toEqual({
		type: 'tv:clock',
		entryId: 'e1',
		positionSec: 12.5,
		serverAt: 1000
	});
});

it('clockFrame relays nothing a copy should not follow', () => {
	const at = 1000;
	expect(clockFrame({ status: 'ended', positionSec: 1, entryId: 'e1' }, playing, at)).toBeNull();
	expect(clockFrame({ status: 'playing', positionSec: 1, entryId: 'old' }, playing, at)).toBeNull();
	expect(clockFrame({ status: 'playing', positionSec: 1 }, playing, at)).toBeNull();
	const paused = { ...playing, isPlaying: false };
	expect(clockFrame({ status: 'playing', positionSec: 1, entryId: 'e1' }, paused, at)).toBeNull();
	for (const bad of [Number.NaN, Infinity, -1, '3' as unknown as number])
		expect(clockFrame({ status: 'playing', positionSec: bad, entryId: 'e1' }, playing, at)).toBeNull();
});

it('pongFrame echoes a finite t0 and refuses anything else', () => {
	expect(pongFrame(42.5, 1000, 2000)).toEqual({ type: 'tv:pong', t0: 42.5, serverAt: 1000, wallAt: 2000 });
	for (const bad of [undefined, null, 'x', Number.NaN, {}]) expect(pongFrame(bad, 1000, 2000)).toBeNull();
});

/** A /tv screen's key that holds no seat: a copy. */
const COPY = 999;

/** A socket the TV channel can answer, keeping what it sent and what it published. */
function socket(data: Partial<Ws['data']>) {
	const sent: unknown[] = [];
	const published: unknown[] = [];
	const ws = {
		data: { roomId: getApp().activeRoomId, ...data },
		send: (s: string) => void sent.push(JSON.parse(s)),
		publish: (_topic: string, s: string) => void published.push(JSON.parse(s))
	} as unknown as Ws;
	return { ws, sent, published };
}

// #2777: a Pi whose clock syncs after boot moves the wall clock and not the monotonic one. TV deadlines are wall time,
// so the pong carries the app's wall clock (`app.now()`) apart from the monotonic one, to the asking screen alone.
it('a TV ping is answered to that screen alone, its wall time from app.now(); a phone ping is not answered', () => {
	const app = getApp();
	const synced = Date.parse('2026-12-05T21:00:00Z');
	const now = app.now;
	app.now = () => synced;
	try {
		const tv = createTvChannel(app);
		const screen = socket({ role: 'tv', tvKey: COPY });
		const ping = { type: 'tv:ping', t0: 7 } as unknown as ClientEvent;
		expect(tv.message(screen.ws, ping, {} as HubDeps)).toBe(true);
		expect(screen.sent).toEqual([{ type: 'tv:pong', t0: 7, serverAt: expect.any(Number), wallAt: synced }]);
		expect(screen.published).toEqual([]);
		const phone = socket({ role: 'phone' });
		tv.message(phone.ws, ping, {} as HubDeps);
		expect([phone.sent, phone.published]).toEqual([[], []]);
	} finally {
		app.now = now;
	}
});

// A copy may only RECEIVE the clock, and only the seated TV can end, fail or release a song (#990's seat): a copy's
// telemetry reaches no handler (the empty deps would throw if it did) and relays nothing.
it("a copy's telemetry moves nothing and relays no clock to the other screens", () => {
	const tv = createTvChannel(getApp());
	const copy = socket({ role: 'tv', tvKey: COPY });
	for (const status of ['playing', 'ended', 'failed', 'resume', 'started']) {
		const report = { type: 'tv:telemetry', status, positionSec: 3, entryId: 'e1' } as unknown as ClientEvent;
		expect(tv.message(copy.ws, report, {} as HubDeps), status).toBe(true);
	}
	expect([copy.sent, copy.published]).toEqual([[], []]);
});
