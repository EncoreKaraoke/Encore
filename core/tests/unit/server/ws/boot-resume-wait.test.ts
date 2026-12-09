// #4087: a room booted with a saved intro on stage starts the song by itself, from the room channel's `bind` alone,
// with no phone, no TV and no other event after boot to run reconcileOnReady.
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import type { QueueEntry } from '$lib/contract';
import type { SocketData } from '$lib/server/ws/socket-data';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = { data: process.env.DATA_DIR };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-bootwait-'));
process.env.DATA_DIR = dataDir;

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');

afterAll(() => {
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

test('boot resumes an intro a restart cut short: the song plays with no event after boot', async () => {
	const app = getApp();
	app.rooms.start(app.activeRoomId, app.now()); // past H-03's Start the party
	const turn: QueueEntry = { id: 'e1', mediaId: 'm1', singerId: 's1', status: 'playing', rotationSeq: 0, addedAt: 1 };
	// What hydrate reads back from a room saved 1 s into a 5 s intro that has since run out.
	app.state.hydrate([turn], {
		currentEntryId: 'e1',
		positionSec: 0,
		isPlaying: false,
		keyShift: 0,
		background: null,
		guideLevel: null,
		introUntil: app.now() - 1
	});
	try {
		const room = createRoomChannel(app, createTvChannel(app));
		room.bind({} as Server<SocketData>);
		await Bun.sleep(20);
		expect(app.state.playback).toMatchObject({ currentEntryId: 'e1', isPlaying: true, introUntil: null });
	} finally {
		// The app is shared with the other files in this run: leave its stage idle and its party unstarted, as found,
		// whether or not the expectation held.
		app.state.hydrate([], null);
		app.state.setPlayback({ currentEntryId: null, isPlaying: false, startedAt: null, startedId: null });
		app.rooms.clearStarted(app.activeRoomId);
	}
});
