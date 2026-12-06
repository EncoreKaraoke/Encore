// A whole-queue move against the REAL server, not a fixture. `assignSeqs` re-derives every `rotationSeq` on every
// mutation, so the behaviour under test IS the interaction between the ops and the ordering layer: hand-writing an
// "after" state would pin a belief about it rather than the thing itself. Real ops go through `handleQueueCommand`.
// (The old Queue tab's reorder mode, whose arms this file also held, went with `/queue`.)
import { test, expect } from 'bun:test';
import { handleQueueCommand, type HubDeps } from '$lib/server/realtime/hub';
import { AuthoritativeState } from '$lib/server/state/store';
import { type ServerEvent, type Media, type QueueEntry, type ClientCommand } from '$lib/contract';
import { EMPTY_SONG_PROFILE } from '$lib/contract';

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/i-instrumental.flac',
	songProfile: EMPTY_SONG_PROFILE
});

let _s = 0;
const addCmd = (id: string, mediaId: string, singerId: string): ClientCommand => ({
	clientOpId: 'op-' + id,
	op: {
		op: 'line.add',
		entry: { id, mediaId, singerId, status: 'queued', rotationSeq: -1, addedAt: ++_s } as QueueEntry
	}
});
const moveToIndexCmd = (id: string, toIdx: number): ClientCommand => ({
	clientOpId: 'op-mvi-' + id + '-' + toIdx,
	op: { op: 'line.move', id, toIdx }
});

function harness(actor = 's1') {
	const published: ServerEvent[] = [];
	const state = new AuthoritativeState();
	const deps: HubDeps = {
		state,
		publish: (e) => published.push(e),
		mediaById: new Map([
			['m1', media('m1')],
			['m2', media('m2')],
			['m3', media('m3')]
		]),
		actorSingerId: actor
	};
	return { published, state, deps };
}

/** The whole queued list, in the order a phone renders it. */
function queuedList(state: AuthoritativeState) {
	return state.entries.filter((e) => e.status === 'queued').sort((a, b) => a.rotationSeq - b.rotationSeq);
}

test('· committing a drag as line.move moves a song to a GLOBAL slot, jumping another singer', () => {
	// A drag commits `line.move` at the index the rows were RENDERED at, which is what a global drop must do and what
	// an own-picks `move` cannot express. `line.move` asks the room's `line` gate even for the actor's own entry; no
	// gate is wired here, so the line is open.
	const { state, deps } = harness('s1');
	handleQueueCommand(addCmd('a', 'm1', 's1'), deps); // s1
	handleQueueCommand(addCmd('x', 'm2', 's2'), { ...deps, actorSingerId: 's2' }); // s2
	handleQueueCommand(addCmd('b', 'm3', 's1'), deps); // s1

	// Fair rotation interleaves the two singers and the exact order is the SERVER's, so read it rather than
	// assume it. The drag drops an s1 song at the FRONT of the whole queue, index 0.
	const before = queuedList(state).map((e) => e.id);
	expect(before).toHaveLength(3);
	expect(before[0]).not.toBe('b'); // sentinel: the move is a real change, not a no-op at its own slot

	handleQueueCommand(moveToIndexCmd('b', 0), deps);

	const after = queuedList(state).map((e) => e.id);
	expect(after[0]).toBe('b'); // landed at the global front, ahead of the other singer's 'x'
	expect(after).toHaveLength(3);
	expect(new Set(after)).toEqual(new Set(before)); // nothing added or dropped, only reordered
});
