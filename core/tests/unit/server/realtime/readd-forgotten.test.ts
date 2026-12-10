// #5228: an Add resent after the op ledger forgot it (a restart, past 10 min) of a turn still waiting in the line is
// re-acked with nothing applied: the turn keeps its place and its key. #5229: inside End the night's Undo a new turn is
// refused `room_ended`, and that resend is still re-acked.
import { test, expect } from 'bun:test';
import { runQueueCommand, type HubDeps } from '$lib/server/realtime/hub';
import { AuthoritativeState } from '$lib/server/state/store';
import type { Media, QueueEntry, ServerEvent } from '$lib/contract';
import { EMPTY_SONG_PROFILE } from '$lib/contract';

const media = (id: string): Media => ({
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
const entry = (id: string, singerId: string, mediaId: string): QueueEntry =>
	({ id, mediaId, singerId, status: 'queued', rotationSeq: 0, addedAt: 1, keyShift: 0 }) as QueueEntry;

function room() {
	const state = new AuthoritativeState();
	const mediaById = new Map(['m1', 'm2', 'm3', 'm4'].map((m) => [m, media(m)]));
	const ledger = new Set<string>();
	let ending = false;
	const published: ServerEvent[] = [];
	const deps = (actorSingerId: string) =>
		({
			state,
			mediaById,
			publish: (e: ServerEvent) => published.push(e),
			now: () => 0,
			actorSingerId,
			nightEnding: () => ending,
			hasOp: (id: string) => ledger.has(id),
			seenOp: (id: string) => (ledger.has(id) ? true : (ledger.add(id), false))
		}) as unknown as HubDeps;
	const add = (id: string, singer: string, mediaId: string, opId: string) =>
		runQueueCommand({ clientOpId: opId, op: { op: 'line.add', entry: entry(id, singer, mediaId) } }, deps(singer));
	const order = () => [...state.entries].sort((a, b) => a.rotationSeq - b.rotationSeq).map((e) => e.id);
	return { state, add, order, published, forget: () => ledger.clear(), end: () => void (ending = true) };
}

test('#5228: a forgotten resend of an Add still waiting keeps the turn in its place, with its key', () => {
	const r = room();
	r.add('a1', 'ana', 'm1', 'o1');
	r.add('b1', 'ben', 'm2', 'o2');
	r.add('a2', 'ana', 'm3', 'o3');
	r.state.applyQueueOp({ op: 'turn.prefs', id: 'a1', keyShift: 3, guideLevel: null });
	const before = r.order();
	const addedAt = r.state.entries.find((e) => e.id === 'a1')!.addedAt;
	r.forget();
	r.published.length = 0;
	expect(r.add('a1', 'ana', 'm1', 'o1')).toEqual({ applied: false });
	expect(r.order()).toEqual(before);
	expect(r.state.entries.find((e) => e.id === 'a1')).toMatchObject({ keyShift: 3, addedAt });
	// Re-acked as any resend is: the room is told, so the sender's pending op clears.
	expect(r.published).toHaveLength(1);
});

test('#5229: inside End the night a new turn is refused room_ended; a resend of one in the line is re-acked', () => {
	const r = room();
	r.add('a1', 'ana', 'm1', 'o1');
	r.end();
	expect(r.add('b1', 'ben', 'm2', 'o2')).toEqual({ refused: expect.objectContaining({ code: 'room_ended' }) });
	expect(r.order()).toEqual(['a1']);
	r.forget();
	expect(r.add('a1', 'ana', 'm1', 'o1')).toEqual({ applied: false });
});
