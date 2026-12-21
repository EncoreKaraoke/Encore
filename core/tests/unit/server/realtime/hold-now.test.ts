// #5231: a song held for a failure's notice (D-11) reads `paused` on `now`, as it always has, but carries the hold's
// end (`heldUntil`) so the TV can tell it from a real pause and show Couldn't play, not Paused. A real pause carries
// no hold, and names who sent it.
import { expect, test } from 'bun:test';
import { EMPTY_SONG_PROFILE, type PlaybackState } from '$lib/contract';
import { buildRoomSnapshot, type RoomFacts, type Sync } from '$lib/server/realtime/room-snapshot';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { factsFor, nothingSung, WARMUP } from './room-facts';

const T0 = Date.parse('2026-12-10T21:00:00Z');
const sync: Sync = {
	type: 'queue:sync',
	rev: 1,
	entries: [{ id: 'jo', mediaId: 'm1', singerId: 'jo', status: 'playing', rotationSeq: 0, addedAt: 1 }],
	singers: [],
	media: [
		{
			id: 'm1',
			source: 'youtube',
			sourceRef: 'm1',
			title: 'm1',
			durationSec: 120,
			stemStatus: 'ready',
			lyricsStatus: 'ready',
			instrumentalRef: 'derived/stems/m1-instrumental.flac',
			songProfile: EMPTY_SONG_PROFILE
		}
	],
	online: [],
	away: []
};
const facts: RoomFacts = factsFor({
	roomId: 'r1',
	code: 'ABC123',
	viewer: undefined,
	tvStatus: 'ok',
	now: T0,
	cheers: EMPTY_CHEERS,
	started: true,
	canKey: true,
	cap: 20,
	phase: WARMUP,
	recap: nothingSung(0)
});
const on = (p: Partial<PlaybackState>): PlaybackState => ({
	currentEntryId: 'jo',
	positionSec: 0,
	isPlaying: false,
	keyShift: 0,
	background: null,
	guideLevel: null,
	...p
});
const nowOf = (p: Partial<PlaybackState>) => buildRoomSnapshot(sync, on(p), facts).now;

test("a song held for a failure's notice reads paused with the hold's end, and names nobody", () => {
	const now = nowOf({ heldUntilMs: T0 + 7_000 });
	expect(now?.state).toBe('paused');
	expect(now?.heldUntil).toBe(new Date(T0 + 7_000).toISOString());
	expect(now?.pausedBy).toBeUndefined();
});

test('a real pause carries no hold and names who sent it; a playing song carries neither', () => {
	const paused = nowOf({ pausedBy: 'sam', startedAt: T0 - 10_000 });
	expect(paused).toMatchObject({ state: 'paused', pausedBy: { singerId: 'sam' } });
	expect(paused?.heldUntil).toBeUndefined();
	const playing = nowOf({ isPlaying: true, startedAt: T0 - 10_000, heldUntilMs: null });
	expect(playing?.state).toBe('playing');
	expect(playing?.heldUntil).toBeUndefined();
});
