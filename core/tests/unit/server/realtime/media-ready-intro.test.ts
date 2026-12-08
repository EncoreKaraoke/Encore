// #3806: a song started because its media just finished making waits in its intro for Start, like one started from
// a socket command. `onMediaReady` once built its own deps without `showsStart`, so it started at once. It now
// passes `serverHub(app)` (pinned by hub-deps-assembly.test.ts); this checks that hub, on the real app, intros.
import { afterAll, expect, jest, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EMPTY_SONG_PROFILE, type Media } from '$lib/contract';

const saved = { data: process.env.DATA_DIR, media: process.env.MEDIA_DIR };
const root = mkdtempSync(join(tmpdir(), 'enc-3806-'));
process.env.DATA_DIR = join(root, 'data');
process.env.MEDIA_DIR = join(root, 'media');

const { getApp, serverHub } = await import('$lib/server/app');
const { reconcileOnReady } = await import('$lib/server/realtime/player');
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
	app.showsStart = (ids) => ids.includes('theo');

	// Fake timers, so the countdown's own timer does not outlive the test.
	jest.useFakeTimers();
	try {
		reconcileOnReady(serverHub(app));
		expect(app.state.playback.currentEntryId).toBe('q1');
		expect(app.state.playback.isPlaying).toBe(false);
		expect(app.state.playback.introUntil).toBeGreaterThan(app.now());
	} finally {
		jest.clearAllTimers();
		jest.useRealTimers();
	}
});
