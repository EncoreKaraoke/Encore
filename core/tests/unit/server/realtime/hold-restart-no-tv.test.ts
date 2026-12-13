// #4137: boot's resumeWait (ws/room.ts `bind`) runs on `serverHub(app)`, which builds no socket. Before, its deps had no
// `tvConnected`, which the failure hold's fallback read as "a TV is here", so a restart inside a hold started the held
// song at boot, before any TV was back. `buildHubDeps` now asks the TV channel when a frame supplies no answer.
import { afterAll, expect, jest, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EMPTY_SONG_PROFILE, type QueueEntry } from '$lib/contract';

const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-4137-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();

const { getApp, serverHub } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { onTvHello, resumeWait } = await import('$lib/server/realtime/player');

afterAll(() => {
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

const app = getApp();
app.rooms.start(app.activeRoomId, app.now());
createTvChannel(app);

test("with no TV back after a restart, a held song's fallback waits for a TV, and a TV's hello starts it", () => {
	expect(serverHub(app).tvConnected?.()).toBe(false);
	const held = {
		id: 'm-4137',
		source: 'youtube',
		sourceRef: 'x',
		title: 'Held',
		durationSec: 120,
		stemStatus: 'ready',
		lyricsStatus: 'ready',
		instrumentalRef: 'derived/stems/m-4137-instrumental.flac',
		songProfile: EMPTY_SONG_PROFILE
	} as const;
	// The row too: without it every write-behind flush fails its foreign key and retries into later files (#5648).
	app.media.upsert(held);
	app.mediaById.set(held.id, held);
	const jo: QueueEntry = { id: 'jo', mediaId: 'm-4137', singerId: 'jo', status: 'playing', rotationSeq: 0, addedAt: 1 };
	app.state.applyQueueOp({ op: 'line.add', entry: jo }, { heldId: null });
	// What a reboot inside the hold hydrates: Jo's song on stage, paused, its hold's fallback already due.
	app.state.setPlayback({ currentEntryId: 'jo', isPlaying: false, heldUntilMs: app.now() - 1 });

	jest.useFakeTimers();
	try {
		resumeWait(serverHub(app)); // what `bind` runs once at boot
		jest.advanceTimersByTime(60_000);
		expect(app.state.playback).toMatchObject({ currentEntryId: 'jo', isPlaying: false });
		// The TV is back: its hello starts the song (a hello's deps say a TV is here).
		onTvHello({ ...serverHub(app), tvConnected: () => true });
		expect(app.state.playback).toMatchObject({ currentEntryId: 'jo', isPlaying: true, heldUntilMs: null });
	} finally {
		jest.useRealTimers();
	}
	expect(() => app.state.flushNow()).not.toThrow();
});
