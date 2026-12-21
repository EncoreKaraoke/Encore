// Keys made ahead, played (#4514 part 2): a song starts on the files made in its preset key, the TV shifts live only
// by what the room changes after that, and On deck says when the key is made.
import { test, expect } from 'bun:test';
import { handlePlayerCommand, landMadeKey, reconcileOnReady } from '$lib/server/realtime/player';
import { AuthoritativeState } from '$lib/server/state/store';
import type { HubDeps } from '$lib/server/realtime/hub';
import { playableMadeKey } from '$lib/server/media/made-keys';
import { stageMediaOf } from '$lib/server/tv/tv-snapshot';
import { buildRoomSnapshot } from '$lib/server/realtime/room-snapshot';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry, type ServerEvent } from '$lib/contract';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { factsFor, nothingSung, WARMUP } from '../realtime/room-facts';

const INST = 'derived/stems/m1-instrumental.flac';
const MIX = 'derived/stems/m1-guidemix.flac';
const P2 = { key: 2, instrumental: 'derived/stems/m1-abckp2-instrumental.flac' };
const made2 = { ...P2, guideMix: 'derived/stems/m1-abckp2-guidemix.flac' };

const song = (over: Partial<Media> = {}): Media => ({
	id: 'm1',
	source: 'youtube',
	sourceRef: 'x',
	title: 'm1',
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: INST,
	guideMixRef: MIX,
	songProfile: EMPTY_SONG_PROFILE,
	madeKeys: { from: INST, made: [made2] },
	...over
});

const entry = (id: string, keyShift: number): QueueEntry => ({
	id,
	mediaId: 'm1',
	singerId: 's1',
	status: 'queued',
	rotationSeq: -1,
	addedAt: 1,
	keyShift
});

function room(m: Media) {
	const state = new AuthoritativeState();
	const deps: HubDeps = { state, publish: (_e: ServerEvent) => {}, mediaById: new Map([['m1', m]]) };
	return { state, deps };
}

test('a made key stands in only while it is the song`s own and covers every file it plays', () => {
	expect(playableMadeKey(song(), 2)).toEqual(made2);
	expect(playableMadeKey(song(), 3)).toBeUndefined();
	expect(playableMadeKey(song(), 0)).toBeUndefined();
	// Made from an instrumental the song no longer plays (a re-separation since).
	expect(playableMadeKey(song({ instrumentalRef: 'derived/stems/m1-new-instrumental.flac' }), 2)).toBeUndefined();
	// A song with a guide mix needs the key's mix too, or its guide would play in the old key.
	expect(playableMadeKey(song({ madeKeys: { from: INST, made: [P2] } }), 2)).toBeUndefined();
	expect(playableMadeKey(song({ guideMixRef: undefined, madeKeys: { from: INST, made: [P2] } }), 2)).toEqual(P2);
	expect(playableMadeKey(song({ stemStatus: 'queued' }), 2)).toBeUndefined();
});

test('the stage plays the baked key`s files and says so; the original files at any other key', () => {
	expect(stageMediaOf(song(), 2)).toMatchObject({
		stemsUrl: `/media/${made2.instrumental}`,
		guideUrl: `/media/${made2.guideMix}`,
		bakedKey: 2
	});
	const plain = stageMediaOf(song(), 0);
	expect(plain).toMatchObject({ stemsUrl: `/media/${INST}`, guideUrl: `/media/${MIX}` });
	expect(plain.bakedKey).toBeUndefined();
	expect(stageMediaOf(song(), 3).bakedKey).toBeUndefined();
});

test('a song starts on its preset`s made files, and a key change mid-song never swaps them', () => {
	const { state, deps } = room(song());
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 2) });
	reconcileOnReady(deps);
	expect(state.playback.currentEntryId).toBe('q1');
	expect(state.playback.bakedKey).toBe(2);
	handlePlayerCommand({ cmd: 'key', entryId: 'q1', semitones: 3 }, { ...deps, actorSingerId: 's1' });
	expect(state.playback.keyShift).toBe(3);
	expect(state.playback.bakedKey).toBe(2);
});

test('a key made only after the song started is not swapped in under it', () => {
	const m = song({ madeKeys: undefined });
	const { state, deps } = room(m);
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 2) });
	reconcileOnReady(deps);
	expect(state.playback.bakedKey).toBe(0);
	m.madeKeys = { from: INST, made: [made2] };
	expect(stageMediaOf(m, state.playback.bakedKey)).toMatchObject({ stemsUrl: `/media/${INST}` });
});

// #5645: a TV that can't shift live hears only made files, so the stage's file follows the key once it is made.
test('on a TV that can`t shift, a mid-song key plays its made file, the key it has until then, and 0 the original', () => {
	const m = song({ madeKeys: undefined });
	const { state, deps } = room(m);
	const tv = { ...deps, actorSingerId: 's1', tvCanKey: () => false };
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 0) });
	reconcileOnReady(deps);
	handlePlayerCommand({ cmd: 'key', entryId: 'q1', semitones: 2 }, tv);
	expect([state.playback.keyShift, state.playback.bakedKey]).toEqual([2, 0]);
	// Made while the song plays: the stage swaps to it, and says so once.
	const sent: ServerEvent[] = [];
	m.madeKeys = { from: INST, made: [made2] };
	expect(landMadeKey({ ...tv, publish: (e) => void sent.push(e) }, 'm1')).toBe(true);
	expect(state.playback.bakedKey).toBe(2);
	expect(sent.map((e) => e.type)).toEqual(['playback:state', 'nowplaying:changed']);
	expect(landMadeKey(tv, 'm1')).toBe(false);
	// Set to a key not made: the room keeps hearing +2. Back to 0: the original files, at once.
	handlePlayerCommand({ cmd: 'key', entryId: 'q1', semitones: 3 }, tv);
	expect(state.playback.bakedKey).toBe(2);
	handlePlayerCommand({ cmd: 'key', entryId: 'q1', semitones: 0 }, tv);
	expect(state.playback.bakedKey).toBe(0);
	// A TV that shifts live keeps its file: landing does nothing there.
	handlePlayerCommand({ cmd: 'key', entryId: 'q1', semitones: 2 }, { ...tv, tvCanKey: () => true });
	expect(landMadeKey({ ...tv, tvCanKey: () => undefined }, 'm1')).toBe(false);
	expect(state.playback.bakedKey).toBe(0);
});

test('On deck learns the turn`s key is made, and only for the key it is set to', () => {
	const turnAt = (keyShift: number, m: Media) => {
		const e = entry('q1', keyShift);
		const snap = buildRoomSnapshot(
			{ type: 'queue:sync', entries: [e], playback: new AuthoritativeState().playback, media: [m] } as never,
			new AuthoritativeState().playback,
			factsFor({
				roomId: 'r1',
				code: 'ABCD',
				viewer: 's1',
				tvStatus: 'none',
				now: 0,
				cheers: EMPTY_CHEERS,
				started: true,
				canKey: true,
				cap: 20,
				phase: WARMUP,
				recap: nothingSung(0)
			})
		);
		return snap.turns.find((t) => t.id === 'q1');
	};
	expect(turnAt(2, song())?.madeKey).toBe(2);
	expect(turnAt(1, song())?.madeKey).toBeUndefined();
	expect(turnAt(2, song({ madeKeys: undefined }))?.madeKey).toBeUndefined();
});
