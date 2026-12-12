// #4597: a song ends without a TV to say so. With none connected (never paired, or one that dropped mid-song) the room
// ends the turn on its own clock, past the song's length plus a grace; a TV still playing, however late, is never cut.
import { test, expect, jest, beforeEach, afterEach } from 'bun:test';
import { END_GRACE_MS, END_GRACE_NO_TV_MS, handlePlayerCommand, handleTelemetry } from '$lib/server/realtime/player';
import type { HubDeps } from '$lib/server/realtime/hub';
import { AuthoritativeState } from '$lib/server/state/store';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry, type ServerEvent } from '$lib/contract';

const SONG_SEC = 8;
const media: Media = {
	id: 'm1',
	source: 'youtube',
	sourceRef: 'x',
	title: 'm1',
	durationSec: SONG_SEC,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/m1-instrumental.flac',
	songProfile: EMPTY_SONG_PROFILE
};
const entry = (id: string, n: number): QueueEntry => ({
	id,
	mediaId: 'm1',
	singerId: id,
	status: 'queued',
	rotationSeq: n,
	addedAt: n
});

/** The song starts with a TV connected; `{ on: false }` drops it right after, before its first report. A song that
 *  comes on stage with no TV holds at its start instead (#5513). */
function room(tv: { on: boolean }) {
	const published: ServerEvent[] = [];
	const state = new AuthoritativeState();
	state.hydrate([entry('bart', 1), entry('lisa', 2)], null);
	let starting = true;
	const deps: HubDeps = {
		state,
		publish: (e) => published.push(e),
		mediaById: new Map([['m1', media]]),
		actorSingerId: 'bart',
		tvConnected: () => starting || tv.on
	};
	handlePlayerCommand({ cmd: 'play' }, deps);
	starting = false;
	return { state, deps };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('a TV gone right after the start: the turn ends once the song and its short grace have run, not before', () => {
	const { state } = room({ on: false });
	expect(state.playback.currentEntryId).toBe('bart');
	jest.advanceTimersByTime(SONG_SEC * 1000 + END_GRACE_NO_TV_MS - 1000);
	expect(state.playback.currentEntryId).toBe('bart');
	jest.advanceTimersByTime(1000);
	expect(state.playback.currentEntryId).toBe('lisa');
	expect(state.entries.find((e) => e.id === 'bart')).toBeUndefined();
});

test('a pause stops the clock: the paused time is not counted', () => {
	const { state, deps } = room({ on: false });
	jest.advanceTimersByTime(4000);
	handlePlayerCommand({ cmd: 'pause' }, deps);
	jest.advanceTimersByTime(60_000);
	expect(state.playback.currentEntryId).toBe('bart');
	handlePlayerCommand({ cmd: 'play' }, deps);
	jest.advanceTimersByTime(4000 + END_GRACE_NO_TV_MS);
	expect(state.playback.currentEntryId).toBe('lisa');
});

test('a Restart with no TV runs the clock from 0 again: the whole song and its grace, from the Restart', () => {
	const { state, deps } = room({ on: false });
	jest.advanceTimersByTime(6000);
	// The playhead is still the start's 0 with no TV report, and a Restart writes 0 again: it must still count.
	handlePlayerCommand({ cmd: 'restart', entryId: 'bart' }, deps);
	jest.advanceTimersByTime(SONG_SEC * 1000 + END_GRACE_NO_TV_MS - 1000);
	expect(state.playback.currentEntryId).toBe('bart');
	jest.advanceTimersByTime(1000);
	expect(state.playback.currentEntryId).toBe('lisa');
});

test('a seek with no TV runs the clock from where it lands', () => {
	const { state, deps } = room({ on: false });
	jest.advanceTimersByTime(2000);
	handlePlayerCommand({ cmd: 'seek', entryId: 'bart', positionSec: 5 }, deps);
	jest.advanceTimersByTime((SONG_SEC - 5) * 1000 + END_GRACE_NO_TV_MS - 1000);
	expect(state.playback.currentEntryId).toBe('bart');
	jest.advanceTimersByTime(1000);
	expect(state.playback.currentEntryId).toBe('lisa');
});

test('a TV that drops partway through: the room runs on from its last report and ends the turn', () => {
	const tv = { on: true };
	const { state, deps } = room(tv);
	for (let s = 1; s <= 5; s++) {
		jest.advanceTimersByTime(1000);
		handleTelemetry({ entryId: 'bart', positionSec: s, playing: true }, deps);
	}
	tv.on = false;
	jest.advanceTimersByTime((SONG_SEC - 5) * 1000 + END_GRACE_NO_TV_MS - 1000);
	expect(state.playback.currentEntryId).toBe('bart');
	jest.advanceTimersByTime(1000);
	expect(state.playback.currentEntryId).toBe('lisa');
});

test('a slow TV that still plays past the song length is never cut', () => {
	const { state, deps } = room({ on: true });
	// Its reports run 30 s behind and past the length the file was listed at.
	for (let s = 0; s < 60; s++) {
		jest.advanceTimersByTime(1000);
		handleTelemetry({ entryId: 'bart', positionSec: Math.max(0, s - 30), playing: true }, deps);
	}
	expect(state.playback.currentEntryId).toBe('bart');
});

test('a connected TV gone quiet gets the long grace before the room ends the turn', () => {
	const { state, deps } = room({ on: true });
	handleTelemetry({ entryId: 'bart', positionSec: 0.5, playing: true }, deps);
	jest.advanceTimersByTime(SONG_SEC * 1000 + END_GRACE_MS - 1000);
	expect(state.playback.currentEntryId).toBe('bart');
	jest.advanceTimersByTime(1000);
	expect(state.playback.currentEntryId).toBe('lisa');
});
