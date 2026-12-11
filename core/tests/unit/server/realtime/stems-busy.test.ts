// #5509: boot re-encodes a song's legacy WAV stems to FLAC and deletes each WAV. A turn on that song started meanwhile
// hands the TV a file about to go, so the turn waits until the re-encode is done, and the pass's reconcile starts it.
import { expect, test } from 'bun:test';
import { handlePlayerCommand, reconcileOnReady } from '$lib/server/realtime/player';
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
	instrumentalRef: 'derived/stems/m1-instrumental.wav',
	songProfile: EMPTY_SONG_PROFILE
};
const entry = (id: string, mediaId = 'm1'): QueueEntry => ({
	id,
	mediaId,
	singerId: id,
	status: 'queued',
	rotationSeq: 0,
	addedAt: 1
});

function room(busy: Set<string>) {
	const state = new AuthoritativeState();
	state.hydrate([entry('maya')], null);
	const deps: HubDeps = {
		state,
		publish: () => {},
		mediaById: new Map([['m1', media]]),
		tvConnected: () => true,
		isHost: () => true,
		stemsBusy: (id) => busy.has(id)
	};
	return { state, deps };
}

test("the boot reconcile starts no turn on a song whose stems are re-encoding, and starts it once they're done", () => {
	const busy = new Set(['m1']);
	const { state, deps } = room(busy);
	reconcileOnReady(deps);
	expect(state.playback.currentEntryId).toBeNull();
	// The pass's `settled` hook: the song is done, so the reconcile starts the turn on the new file.
	busy.delete('m1');
	reconcileOnReady(deps);
	expect(state.playback).toMatchObject({ currentEntryId: 'maya', isPlaying: true });
});

test("the host's Play waits for the re-encode too, and no playing state is latched", () => {
	const busy = new Set(['m1']);
	const { state, deps } = room(busy);
	handlePlayerCommand({ cmd: 'play' }, deps);
	expect(state.playback).toMatchObject({ currentEntryId: null, isPlaying: false });
});

test('a song whose stems are not re-encoding starts as before', () => {
	const { state, deps } = room(new Set(['other']));
	reconcileOnReady(deps);
	expect(state.playback.currentEntryId).toBe('maya');
});
