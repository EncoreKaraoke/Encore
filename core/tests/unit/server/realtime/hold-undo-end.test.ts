// #3887: a song held for a failure's Skipped notice (player.ts `advance` -> `heldForNotice`) when End the night opens
// its Undo window. Inside the window the TV's `resume` and the fallback both start nothing (`startHeld` returns on
// `stageHeld`), which is right; the fallback then looks again each second, as the intro's countdown does, so after an
// Undo of End the night the held song starts. Before, it was one-shot and the song stayed paused for good.
import { expect, jest, test } from 'bun:test';
import { HOLD_FALLBACK_MS, handlePlayerCommand, handleTelemetry, reconcileOnReady } from '$lib/server/realtime/player';
import type { HubDeps } from '$lib/server/realtime/hub';
import { AuthoritativeState } from '$lib/server/state/store';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry } from '$lib/contract';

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
let seq = 0;
const entry = (id: string): QueueEntry => ({
	id,
	mediaId: 'm1',
	singerId: id,
	status: 'queued',
	rotationSeq: seq,
	addedAt: ++seq
});

test('a failure-held song whose hold ran out inside End the night’s window starts once the end is undone', () => {
	jest.useFakeTimers();
	try {
		const state = new AuthoritativeState();
		state.hydrate([entry('maya'), entry('theo'), entry('ana')], null);
		let ending = false;
		const deps: HubDeps = {
			state,
			publish: () => {},
			mediaById: new Map([['m1', media]]),
			actorSingerId: 'theo',
			tvConnected: () => true,
			stageHeld: () => ending
		};
		handlePlayerCommand({ cmd: 'play' }, deps);
		handleTelemetry({ entryId: 'maya', positionSec: 100, ended: true }, deps);
		// Theo's song fails; Ana's is held, paused, behind the TV's Skipped notice.
		handleTelemetry({ entryId: 'theo', positionSec: 0, failed: true }, deps);
		expect(state.playback).toMatchObject({ currentEntryId: 'ana', isPlaying: false });

		// The host taps End the night during the notice: the 1-minute Undo window opens.
		ending = true;
		jest.advanceTimersByTime(4_000);
		handleTelemetry({ entryId: 'ana', positionSec: 0, resume: true }, deps); // the notice clears: refused, rightly
		jest.advanceTimersByTime(HOLD_FALLBACK_MS); // the fallback: refused, rightly
		expect(state.playback.isPlaying).toBe(false);

		// Undo (night-end.ts undoEnd): the window closes and the hub reconciles.
		ending = false;
		reconcileOnReady(deps);
		jest.advanceTimersByTime(60_000);

		// The night goes on, so Ana's held song must start, as an intro held by the same window does.
		expect(state.playback).toMatchObject({ currentEntryId: 'ana', isPlaying: true });
	} finally {
		jest.useRealTimers();
	}
});
