// #3806: a song started because its media just finished making waits in its intro for Start, like one started from
// a socket command. `onMediaReady` once built its own deps without `showsStart`, so it started at once. It now
// passes `serverHub(app)` (also pinned by hub-deps-assembly.test.ts). This drives getApp's own `onMediaReady`
// through the worker hub: a held remake swapped in by `settle` is the path that reaches it with no worker socket.
import { afterAll, expect, jest, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EMPTY_SONG_PROFILE, type Media } from '$lib/contract';

const saved = { data: process.env.DATA_DIR, media: process.env.MEDIA_DIR };
const root = mkdtempSync(join(tmpdir(), 'enc-3806-'));
process.env.DATA_DIR = join(root, 'data');
process.env.MEDIA_DIR = join(root, 'media');

const { getApp } = await import('$lib/server/app');
const APP_KEY = Symbol.for('encore.app');
const g = globalThis as Record<PropertyKey, unknown>;
const before = g[APP_KEY];

afterAll(() => {
	if (before === undefined) delete g[APP_KEY];
	else g[APP_KEY] = before;
	for (const [key, value] of [
		['DATA_DIR', saved.data],
		['MEDIA_DIR', saved.media]
	] as const)
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	rmSync(root, { recursive: true, force: true });
});

const ready = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: id,
	title: id,
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

test('a turn that starts because its song became ready enters its intro when its singer’s phone shows Start', () => {
	delete g[APP_KEY];
	const app = getApp();
	// The party is on and nothing is on stage: the room was waiting for this song to finish making.
	app.state.hydrate(
		[{ id: 'q1', mediaId: 'm1', singerId: 'theo', status: 'queued', rotationSeq: 0, addedAt: 1 }],
		null
	);
	app.rooms.start(app.activeRoomId, app.now());
	app.mediaById.set('m1', ready('m1'));
	app.media.upsert(app.mediaById.get('m1')!);
	app.outbox.showsStart = (ids) => ids.includes('theo');
	// A remake of m1 that finished while it played, held; nothing plays now, so `settle` swaps it in and tells
	// `onMediaReady`, which reconciles the room.
	const job = app.jobs.enqueue('m1', 'stems-remake', 0, app.now());
	app.jobs.assign(job.id, 'w1', null, app.now());
	app.jobs.accept(job.id, null, app.now());
	const done = { type: 'job:complete', workerId: 'w1', jobId: job.id, artifacts: { stems: {} } };
	app.jobs.completeHeld(job.id, JSON.stringify(done), app.now());
	app.workerHub.settlement.restoreHeld();

	// Fake timers, so the countdown's own timer does not outlive the test.
	jest.useFakeTimers();
	try {
		app.workerHub.settlement.settle();
		expect(app.state.playback.currentEntryId).toBe('q1');
		expect(app.state.playback.isPlaying).toBe(false);
		expect(app.state.playback.introUntil).toBeGreaterThan(app.now());
	} finally {
		jest.clearAllTimers();
		jest.useRealTimers();
	}
});
