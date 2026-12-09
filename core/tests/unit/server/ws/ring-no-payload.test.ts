// #3963: the delta ring logs each broadcast's room-wide deltas only, never the ServerEvent that caused it.
import { afterAll, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-ring-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp } = await import('$lib/server/app');
const { syncEvent } = await import('$lib/server/realtime/hub');
const { DeltaRing } = await import('$lib/server/realtime/ring');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');

afterAll(() => {
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

test('a broadcast appends its deltas to the ring, and not the event', () => {
	const app = getApp();
	const room = createRoomChannel(app, createTvChannel(app));
	const append = spyOn(DeltaRing.prototype, 'append');
	try {
		room.broadcast(syncEvent(app.state));
		room.broadcast({ type: 'playback:state', state: app.state.playback, rev: app.state.rev });
		expect(append).toHaveBeenCalledTimes(2);
		for (const [logged] of append.mock.calls) expect(Array.isArray(logged)).toBe(true);
	} finally {
		append.mockRestore();
	}
});
