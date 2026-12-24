// #5264: a song ends, a phase switch held for it applies inside the hand-off. #6052: no between-songs card holds the
// next turn any more (T-09, T-10 and T-11 are gone), so the next turn starts as the hand-off ends.
import { expect, test } from 'bun:test';
import { handlePlayerCommand, handleTelemetry } from '$lib/server/realtime/player';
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

test('the song ends with a phase held for it: the switch is told first, and the next turn waits for no card', () => {
	const state = new AuthoritativeState();
	state.hydrate([entry('maya'), entry('theo')], null);
	const ended: (string | null)[] = [];
	const deps: HubDeps = {
		state,
		publish: () => {},
		mediaById: new Map([['m1', media]]),
		tvConnected: () => true,
		songEnded: () => void ended.push(state.playback.currentEntryId)
	};
	handlePlayerCommand({ cmd: 'play' }, deps);
	expect(state.playback.currentEntryId).toBe('maya');
	handleTelemetry({ entryId: 'maya', positionSec: 100, ended: true }, deps);
	expect(ended).toEqual(['maya']);
	expect(state.playback.currentEntryId).toBe('theo');
});
