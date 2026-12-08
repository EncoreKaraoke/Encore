// `nowplaying:changed` feeds the TV's Up next strip, the Next up card and the gapless preload slot, and
// every BROADCAST producer of it was a PLAYBACK transition, so an add/remove/move mid-song changed WHO
// PLAYS NEXT with nothing re-broadcasting it. Expected values are HARD-CODED entry ids, never re-derived
// via `upNextAfter`: a test recomputing the projection with the code's own function could not detect a
// wrong projection at all.
import { test, expect } from 'bun:test';
import type { HubDeps } from '$lib/server/realtime/hub';
import type { EncoreApp } from '$lib/server/app';
import { createPhoneChannel } from '$lib/server/ws/phone';
import type { RoomChannel } from '$lib/server/ws/room';
import type { Ws } from '$lib/server/ws/socket-data';
import { AuthoritativeState } from '$lib/server/state/store';
import { EMPTY_SONG_PROFILE } from '$lib/contract';
import { type ServerEvent, type Media, type QueueEntry, type ClientCommand } from '$lib/contract';

/** A finished song: both required gates done (readyToSing → true), so rotation will play it. */
const readyMedia = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

/** A song still PROCESSING: `readyToSing` is false, so `upNextAfter` holds its rotation slot but walks
 *  past it, and it must never be advertised as the song that plays next. */
const processingMedia = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 100,
	// Gate is `stemStatus === 'ready' && !!instrumentalRef` (gates.ts); instrumentalRef is OPTIONAL, so omitted.
	stemStatus: 'queued',
	lyricsStatus: 'queued',
	songProfile: EMPTY_SONG_PROFILE
});

let _s = 0;
const addCmd = (id: string, mediaId: string, singerId: string): ClientCommand => ({
	clientOpId: 'add-' + id + '-' + ++_s,
	op: {
		op: 'line.add',
		entry: { id, mediaId, singerId, status: 'queued', rotationSeq: -1, addedAt: ++_s } as QueueEntry
	}
});
const removeCmd = (id: string): ClientCommand => ({
	clientOpId: 'rm-' + id + '-' + ++_s,
	op: { op: 'line.remove', id }
});

function harness() {
	const published: ServerEvent[] = [];
	const state = new AuthoritativeState();
	const deps: HubDeps = {
		state,
		publish: (e) => published.push(e),
		mediaById: new Map([
			['m-ready-1', readyMedia('m-ready-1')],
			['m-processing', processingMedia('m-processing')],
			['m-ready-3', readyMedia('m-ready-3')],
			['m-ready-4', readyMedia('m-ready-4')]
		]),
		actorSingerId: 's1'
	};
	return { published, state, deps };
}

/** The advertised next: the `upNext` of the LAST `nowplaying:changed` a client would have received. */
function advertisedUpNextId(published: ServerEvent[]): string | null | undefined {
	const np = published.filter((e) => e.type === 'nowplaying:changed').at(-1) as
		Extract<ServerEvent, { type: 'nowplaying:changed' }> | undefined;
	if (!np) return undefined; // nothing was ever broadcast — the client holds whatever it had
	return np.current === null && np.upNext === null ? null : (np.upNext?.id ?? null);
}

/** The phone channel's real `queue:command` arm (ws/phone.ts), on a room that only records what it was asked. */
const room = { sendTo: () => {}, refreshMembership: () => {}, flushTo: () => {} } as unknown as RoomChannel;
const phone = createPhoneChannel({} as EncoreApp, room);
function queueCommandArm(command: ClientCommand, deps: HubDeps) {
	phone.message({} as Ws, { type: 'queue:command', command }, deps);
}

test('a queue mutation mid-song re-broadcasts the TRUE next, and never the processing entry holding the head slot', () => {
	const { state, deps, published } = harness();

	// Queued FIRST but still processing, so it holds the rotation head and every "what plays next" walks past it.
	deps.actorSingerId = 's2';
	queueCommandArm(addCmd('q2', 'm-processing', 's2'), deps);
	expect(state.playback.currentEntryId).toBeNull();

	// s1's finished song arrives and auto-starts (room was idle → the recovery branch).
	deps.actorSingerId = 's1';
	queueCommandArm(addCmd('q1', 'm-ready-1', 's1'), deps);
	expect(state.playback.currentEntryId).toBe('q1');
	expect(state.playback.isPlaying).toBe(true);
	// q2 keeps its slot but is not singable, so there is still no next.
	expect(advertisedUpNextId(published)).toBeNull();

	// Transition 1, the reported window: an ADD mid-song. The current entry RESOLVES, so only the tail emit runs.
	deps.actorSingerId = 's3';
	const beforeAdd = published.length;
	queueCommandArm(addCmd('q3', 'm-ready-3', 's3'), deps);
	// An untouched playing entry proves no recovery ran; EXACTLY ONE emit is what makes the unconditional call safe.
	expect(state.playback.currentEntryId).toBe('q1');
	expect(published.slice(beforeAdd).filter((e) => e.type === 'nowplaying:changed').length).toBe(1);
	// HARD-CODED: q3 is the true next. q2 sits ahead of it in the rotation and is skipped for now.
	expect(advertisedUpNextId(published)).toBe('q3');
	expect(advertisedUpNextId(published)).not.toBe('q2');

	// Transition 2: the advertised song is REMOVED mid-song. q2 is still processing, so truth is "no next".
	queueCommandArm(removeCmd('q3'), deps);
	expect(state.playback.currentEntryId).toBe('q1');
	expect(advertisedUpNextId(published)).toBeNull();

	// Transition 3: a new finished song arrives and becomes the true next.
	queueCommandArm(addCmd('q4', 'm-ready-4', 's3'), deps);
	expect(state.playback.currentEntryId).toBe('q1');
	expect(advertisedUpNextId(published)).toBe('q4');
	// The processing entry is STILL never advertised, across all three transitions.
	expect(published.filter((e) => e.type === 'nowplaying:changed').every((e) => e.upNext?.id !== 'q2')).toBe(true);
});

test('a mutation on the recovery path (the room was idle) still publishes nowplaying once, never twice', () => {
	const { state, deps, published } = harness();
	queueCommandArm(addCmd('q1', 'm-ready-1', 's1'), deps);
	expect(state.playback.currentEntryId).toBe('q1');
	expect(published.filter((e) => e.type === 'nowplaying:changed')).toHaveLength(1);
});
