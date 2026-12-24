// #4087: a room booted with a saved intro on stage resumes its wait from the room channel's `bind` alone, with no
// phone, no TV and no other event after boot to run reconcileOnReady.
import { afterAll, expect, test } from 'bun:test';
import { unstartParty } from '$lib/server/db/test-db';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'bun';
import { EMPTY_SONG_PROFILE, type QueueEntry } from '$lib/contract';
import type { SocketData } from '$lib/server/ws/socket-data';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = { data: process.env.DATA_DIR };
const dataDir = mkdtempSync(join(tmpdir(), 'enc-bootwait-'));
process.env.DATA_DIR = dataDir;

const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { inIntro } = await import('$lib/server/realtime/stage-room');

afterAll(() => {
	if (envBefore.data === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore.data;
	rmSync(dataDir, { recursive: true, force: true });
});

test('#5378: boot starts the ready turn an empty stage held, whatever held it lost with memory', async () => {
	const app = getApp();
	app.rooms.start(app.activeRoomId, app.now());
	app.mediaById.set('m2', {
		id: 'm2',
		source: 'youtube',
		sourceRef: 'x',
		title: 'Next',
		durationSec: 120,
		stemStatus: 'ready',
		lyricsStatus: 'ready',
		instrumentalRef: 'derived/stems/m2-instrumental.flac',
		songProfile: EMPTY_SONG_PROFILE
	});
	app.media.upsert(app.mediaById.get('m2')!);
	const turn: QueueEntry = { id: 'e2', mediaId: 'm2', singerId: 's2', status: 'queued', rotationSeq: 0, addedAt: 1 };
	// What hydrate reads back from a room saved in the card's gap: song 1 gone, the stage idle, turn 2 ready.
	app.state.hydrate([turn], {
		currentEntryId: null,
		positionSec: 0,
		isPlaying: false,
		keyShift: 0,
		background: null,
		guideLevel: null
	});
	try {
		const room = createRoomChannel(app, createTvChannel(app));
		room.bind({} as Server<SocketData>);
		await Bun.sleep(20);
		expect(app.state.playback.currentEntryId).toBe('e2');
	} finally {
		app.state.hydrate([], null);
		app.state.setPlayback({ currentEntryId: null, isPlaying: false, startedAt: null, startedId: null });
		unstartParty(app.db, app.activeRoomId);
		app.mediaById.delete('m2');
	}
});

// #4683: with no TV back yet the song waits in its intro, armed, and counts down again once one is.
test('boot resumes an intro a restart cut short: with no TV yet, it waits in its intro', async () => {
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
		expect(app.state.playback).toMatchObject({ currentEntryId: 'e1', isPlaying: false });
		expect(inIntro({ state: app.state }, 'e1')).toBe(true);
	} finally {
		// The app is shared with the other files in this run: leave its stage idle and its party unstarted, as found,
		// whether or not the expectation held.
		app.state.hydrate([], null);
		app.state.setPlayback({ currentEntryId: null, isPlaying: false, startedAt: null, startedId: null });
		unstartParty(app.db, app.activeRoomId);
	}
});
