// #3587: a turn carries the guide it plays (its own preset, else the room's default) and, apart, its own preset, so
// the On deck card can send a key change without pinning the room's default onto the turn.
import { expect, test } from 'bun:test';
import { DEFAULT_ROOM_SETTINGS, EMPTY_SONG_PROFILE, type PlaybackState, type QueueEntry } from '$lib/contract';
import { buildRoomSnapshot, type RoomFacts, type Sync } from '$lib/server/realtime/room-snapshot';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { factsFor, nothingSung, WARMUP } from './room-facts';

const entry = (id: string, i: number, guideLevel?: number | null): QueueEntry => ({
	id,
	mediaId: 'm1',
	singerId: `s-${id}`,
	status: 'queued',
	rotationSeq: i,
	addedAt: i + 1,
	...(guideLevel !== undefined && { guideLevel })
});
const IDLE: PlaybackState = {
	currentEntryId: null,
	positionSec: 0,
	isPlaying: false,
	keyShift: 0,
	background: null,
	guideLevel: null
};
const sync: Sync = {
	type: 'queue:sync',
	rev: 1,
	entries: [entry('a', 0), entry('b', 1, null), entry('c', 2, 0), entry('d', 3, 1)],
	singers: [],
	media: [
		{
			id: 'm1',
			source: 'youtube',
			sourceRef: 'm1',
			title: 'm1',
			durationSec: 120,
			stemStatus: 'ready',
			lyricsStatus: 'ready',
			instrumentalRef: 'derived/stems/m1-instrumental.flac',
			songProfile: EMPTY_SONG_PROFILE
		}
	],
	online: [],
	away: []
};
const facts: RoomFacts = factsFor({
	roomId: 'r1',
	code: 'ABC123',
	viewer: undefined,
	tvStatus: 'ok',
	now: 0,
	cheers: EMPTY_CHEERS,
	started: true,
	canKey: true,
	cap: 20,
	phase: WARMUP,
	recap: nothingSung(0)
});

test('a turn with no preset plays the room`s default and has no preset; one with a preset (Off included) has it', () => {
	const turns = buildRoomSnapshot(sync, IDLE, facts).turns;
	const of = (id: string) => turns.find((t) => t.id === id);
	const room = DEFAULT_ROOM_SETTINGS.guideLevelDefault;
	expect([of('a'), of('b')].map((t) => [t?.guideLevel, t?.guidePreset])).toEqual([
		[room, null],
		[room, null]
	]);
	expect([of('c'), of('d')].map((t) => [t?.guideLevel, t?.guidePreset])).toEqual([
		[0, 0],
		[1, 1]
	]);
});
