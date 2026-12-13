// #1078: phones say "You're up" for a song only once the TV has started it (`startedId`), with a fallback for a TV
// that never says so, and none for a song the TV fails.
import { test, expect, jest } from 'bun:test';
import { START_CONFIRM_MS, handlePlayerCommand, handleTelemetry, reconcileOnReady } from '$lib/server/realtime/player';
import { handleQueueCommand, type HubDeps } from '$lib/server/realtime/hub';
import { AuthoritativeState } from '$lib/server/state/store';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry, type ServerEvent } from '$lib/contract';

const media: Media = {
	id: 'm1',
	source: 'youtube',
	sourceRef: 'x',
	title: 'm1',
	durationSec: 100,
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

function room(tvConnected = true, ids = ['maya', 'theo']) {
	const published: ServerEvent[] = [];
	const state = new AuthoritativeState();
	state.hydrate(
		ids.map((id, i) => entry(id, i + 1)),
		null
	);
	const deps: HubDeps = {
		state,
		publish: (e) => published.push(e),
		mediaById: new Map([['m1', media]]),
		actorSingerId: 'maya',
		tvConnected: () => tvConnected
	};
	handlePlayerCommand({ cmd: 'play' }, deps);
	return { state, deps, published };
}

test("the TV's first frame past 0 confirms the start, and only for the current song", () => {
	const { state, deps, published } = room();
	expect(state.playback.currentEntryId).toBe('maya');
	expect(state.playback.startedId).toBeNull();
	// A dead file's element can report 0 without playing.
	handleTelemetry({ entryId: 'maya', positionSec: 0, playing: true }, deps);
	expect(state.playback.startedId).toBeNull();
	handleTelemetry({ entryId: 'theo', positionSec: 0.3, playing: true }, deps);
	expect(state.playback.startedId).toBeNull();
	const before = published.length;
	handleTelemetry({ entryId: 'maya', positionSec: 0.3, playing: true }, deps);
	expect(state.playback.startedId).toBe('maya');
	expect(published.slice(before)).toEqual([{ type: 'playback:state', state: state.playback, rev: state.rev }]);
	// Once: the ~4 Hz stream that follows publishes nothing more.
	handleTelemetry({ entryId: 'maya', positionSec: 0.6, playing: true }, deps);
	expect(published.length).toBe(before + 1);
});

test("the TV's `started` confirms at once and leaves the playhead alone", () => {
	const { state, deps } = room();
	handleTelemetry({ entryId: 'maya', positionSec: 42 }, deps);
	handleTelemetry({ entryId: 'theo', positionSec: 0, started: true }, deps);
	expect(state.playback.startedId).toBeNull();
	handleTelemetry({ entryId: 'maya', positionSec: 0, started: true }, deps);
	expect(state.playback.startedId).toBe('maya');
	// A `playing` event after a mid-song stall must not rewind the room.
	expect(state.playback.positionSec).toBe(42);
});

test('a song the TV fails is never confirmed, and its fallback cannot confirm the next one early', () => {
	jest.useFakeTimers();
	try {
		const { state, deps } = room();
		jest.advanceTimersByTime(START_CONFIRM_MS - 1);
		handleTelemetry({ entryId: 'maya', positionSec: 0, failed: true }, deps);
		expect(state.playback.currentEntryId).toBe('theo');
		// Maya's fallback comes due: it names a start that is over.
		jest.advanceTimersByTime(1);
		expect(state.playback.startedId).toBeNull();
		// Theo's song waits behind the Skipped notice, then gets its own full window.
		handleTelemetry({ entryId: 'theo', positionSec: 0, resume: true }, deps);
		expect(state.playback.isPlaying).toBe(true);
		jest.advanceTimersByTime(START_CONFIRM_MS - 1);
		expect(state.playback.startedId).toBeNull();
		jest.advanceTimersByTime(1);
		expect(state.playback.startedId).toBe('theo');
	} finally {
		jest.useRealTimers();
	}
});

test('a TV that never reports: the fallback confirms the start, not before', () => {
	jest.useFakeTimers();
	try {
		const { state } = room();
		jest.advanceTimersByTime(START_CONFIRM_MS - 1);
		expect(state.playback.startedId).toBeNull();
		jest.advanceTimersByTime(1);
		expect(state.playback.startedId).toBe('maya');
	} finally {
		jest.useRealTimers();
	}
});

test('with no TV connected there is nothing to wait for', () => {
	// The song holds at its start with no TV (#5513); the singer's own Start plays it, and phones are told at once.
	const { state, deps } = room(false);
	expect(state.playback).toMatchObject({ currentEntryId: 'maya', isPlaying: false, startedId: null });
	handlePlayerCommand({ cmd: 'play' }, deps);
	expect(state.playback).toMatchObject({ isPlaying: true, startedId: 'maya' });
});

test('a song that fails mid-song and comes back by Try again, with nothing between, waits for the TV again', () => {
	const { state, deps } = room(true, ['maya']);
	handleTelemetry({ entryId: 'maya', positionSec: 0, started: true }, deps);
	expect(state.playback.startedId).toBe('maya');
	handleTelemetry({ entryId: 'maya', positionSec: 40, failed: true }, deps);
	expect(state.playback.currentEntryId).toBeNull();
	expect(state.playback.startedId).toBeNull();
	handleQueueCommand({ clientOpId: 'c1', op: { op: 'turn.retry', id: 'maya' } }, deps);
	reconcileOnReady(deps);
	expect(state.playback).toMatchObject({ currentEntryId: 'maya', isPlaying: true, startedId: null });
	handleTelemetry({ entryId: 'maya', positionSec: 0, started: true }, deps);
	expect(state.playback.startedId).toBe('maya');
});

test('#5428: the stage arms its timers through the room setTimer, and the start confirm runs when that timer does', () => {
	const timers: { ms: number; run: () => void }[] = [];
	const state = new AuthoritativeState();
	state.hydrate([entry('maya', 1), entry('theo', 2)], null);
	const deps: HubDeps = {
		state,
		publish: () => {},
		mediaById: new Map([['m1', media]]),
		actorSingerId: 'maya',
		setTimer: (ms, run) => timers.push({ ms, run })
	};
	handlePlayerCommand({ cmd: 'play' }, deps);
	const confirm = timers.filter((t) => t.ms === START_CONFIRM_MS);
	expect(confirm).toHaveLength(1);
	expect(state.playback).toMatchObject({ currentEntryId: 'maya', isPlaying: true, startedId: null });
	confirm[0]!.run();
	expect(state.playback.startedId).toBe('maya');
});
