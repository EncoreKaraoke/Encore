// #3672: `now.guideLevel` is the level the song plays at, as the TV's snapshot resolves it: the song's own override,
// else the room's default. Raw, a song with no override read as Off on the phone while the TV played the default.
import { expect, test } from 'bun:test';
import { DEFAULT_ROOM_SETTINGS, type EffectiveSettings, type PlaybackState, type QueueEntry } from '$lib/contract';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { factsFor, nothingSung, WARMUP } from './room-facts';

const entry = { id: 'e1', mediaId: 'm1', singerId: 'ana', status: 'playing', addedAt: 0, rotationSeq: 0 };
const facts = factsFor({
	roomId: 'r1',
	code: 'PINE42',
	viewer: undefined,
	tvStatus: 'none' as const,
	now: 0,
	cheers: EMPTY_CHEERS,
	started: true,
	canKey: true,
	cap: 20,
	phase: WARMUP,
	recap: nothingSung(0)
});
const playing = (guideLevel: number | null): PlaybackState => ({
	currentEntryId: 'e1',
	positionSec: 5,
	isPlaying: true,
	keyShift: 0,
	background: null,
	guideLevel
});
const sync = (guideLevelDefault?: number): Sync => ({
	type: 'queue:sync',
	rev: 1,
	entries: [entry as QueueEntry],
	singers: [],
	media: [],
	online: [],
	away: [],
	...(guideLevelDefault !== undefined && {
		settings: { room: { ...DEFAULT_ROOM_SETTINGS, guideLevelDefault } } as EffectiveSettings
	})
});
const guideOf = (s: Sync, level: number | null) => buildRoomSnapshot(s, playing(level), facts).now?.guideLevel;

test("#3672: a song with no override carries the room's default, the level the TV plays", () => {
	expect(guideOf(sync(), null)).toBe(DEFAULT_ROOM_SETTINGS.guideLevelDefault);
	expect(guideOf(sync(1), null)).toBe(1);
	expect(guideOf(sync(0), null)).toBe(0);
});

test("#3672: the song's own level, 0 included, wins over the room's default", () => {
	expect(guideOf(sync(0.35), 0)).toBe(0);
	expect(guideOf(sync(0), 0.6)).toBe(0.6);
});
