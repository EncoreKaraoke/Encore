// #5494: a song reads ready only when rotation can start it. Stems done with the lyrics step still running is not
// ready, so the phone shows no Play, and a Play sent anyway on the idle stage is refused, never a silent ack.
import { expect, test } from 'bun:test';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry } from '$lib/contract';
import type { HubDeps } from '$lib/server/realtime/hub';
import { createPlayback } from '$lib/server/realtime/playback-cmd';
import { reconcileOnReady } from '$lib/server/realtime/player';
import { songOf } from '$lib/server/realtime/room-snapshot';
import { createSigner } from '$lib/server/signed-token';
import { AuthoritativeState } from '$lib/server/state/store';

function room() {
	// Stems written, align queued: what the stems job leaves behind.
	const m: Media = {
		id: 'm1',
		source: 'youtube',
		sourceRef: 'x',
		title: 'm1',
		durationSec: 120,
		stemStatus: 'ready',
		lyricsStatus: 'queued',
		instrumentalRef: 'derived/stems/m1-instrumental.flac',
		songProfile: EMPTY_SONG_PROFILE
	};
	const entry: QueueEntry = { id: 'jo', mediaId: 'm1', singerId: 'jo', status: 'queued', rotationSeq: 0, addedAt: 1 };
	const state = new AuthoritativeState();
	state.hydrate([entry], null);
	const deps: HubDeps = {
		state,
		publish: () => {},
		mediaById: new Map([['m1', m]]),
		actorSingerId: 'ana',
		now: () => 1_000_000,
		partyStarted: () => true,
		stageHeld: () => false
	} as HubDeps;
	return { m, state, deps };
}

test('stems done, lyrics still aligning: not ready, and a Play is refused', () => {
	const { m, state, deps } = room();
	expect(songOf(m).state).toBe('prep');
	reconcileOnReady(deps);
	expect(state.playback.currentEntryId).toBeNull();
	const res = createPlayback(createSigner(), () => 1_000_000).run({ op: 'play.resume' }, deps);
	expect(res).toEqual({ ok: false, code: 'stale' });
	expect(state.playback.currentEntryId).toBeNull();
});

test('the lyrics step settles: ready, and the song starts by itself', () => {
	const { m, state, deps } = room();
	m.lyricsStatus = 'ready';
	expect(songOf(m).state).toBe('ready');
	reconcileOnReady(deps);
	expect(state.playback.currentEntryId).toBe('jo');
	expect(state.playback.isPlaying).toBe(true);
});
