// #5264 (T-09 §1, T-10 §1, DL-BLD-104): a song ends, a phase switch held for it applies inside the hand-off, and the
// next turn waits while the TV shows its between-songs card, then starts when the hub's card timer reconciles.
import { expect, test } from 'bun:test';
import { handlePlayerCommand, handleTelemetry, reconcileOnReady } from '$lib/server/realtime/player';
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

test('the song ends with a phase held for it: the switch is told first, the next turn waits for the card', () => {
	const state = new AuthoritativeState();
	state.hydrate([entry('maya'), entry('theo')], null);
	let card = false;
	const ended: (string | null)[] = [];
	const deps: HubDeps = {
		state,
		publish: () => {},
		mediaById: new Map([['m1', media]]),
		tvConnected: () => true,
		cardsDue: () => card,
		// The hub's hook: the held pick applies and asks T-09, so a card is due from here.
		songEnded: () => {
			ended.push(state.playback.currentEntryId);
			card = true;
		}
	};
	handlePlayerCommand({ cmd: 'play' }, deps);
	expect(state.playback.currentEntryId).toBe('maya');
	handleTelemetry({ entryId: 'maya', positionSec: 100, ended: true }, deps);
	expect(ended).toEqual(['maya']);
	expect(state.playback).toMatchObject({ currentEntryId: null, isPlaying: false });
	// A queue change while T-09 shows starts nothing either.
	reconcileOnReady(deps);
	expect(state.playback.currentEntryId).toBeNull();
	// The card's end: the hub's timer reconciles and Theo's turn starts.
	card = false;
	reconcileOnReady(deps);
	expect(state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: true });
});

test("the host's Play while a card is up ends the card and starts the next turn, not a dead tap", () => {
	const state = new AuthoritativeState();
	state.hydrate([entry('ana')], null);
	let card = true;
	let ends = 0;
	const deps: HubDeps = {
		state,
		publish: () => {},
		mediaById: new Map([['m1', media]]),
		tvConnected: () => true,
		isHost: () => true,
		cardsDue: () => card,
		endCards: () => {
			ends++;
			card = false;
		}
	};
	reconcileOnReady(deps);
	expect(state.playback.currentEntryId).toBeNull();
	handlePlayerCommand({ cmd: 'play' }, deps);
	expect(ends).toBe(1);
	expect(state.playback).toMatchObject({ currentEntryId: 'ana', isPlaying: true });
});
