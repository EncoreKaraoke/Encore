// AT-BE-11 (ENC-NGBE-010, NEW-02): the room's songs carry the measured vocal range, so Now and Your song can draw
// the Range row; a song with no range data, and a hidden Surprise's stub, carry none.
import { expect, test } from 'bun:test';
import {
	EMPTY_SONG_PROFILE,
	rangeLabel,
	surpriseStubId,
	type Media,
	type PlaybackState,
	type QueueEntry
} from '$lib/contract';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { surpriseStub } from '$lib/server/realtime/surprise';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { factsFor, nothingSung, WARMUP } from './room-facts';

const RANGE = { lowMidi: 45, highMidi: 71, p05Midi: 50, p95Midi: 67 };
const media = (id: string, ranged: boolean): Media => ({
	id,
	source: 'youtube',
	sourceRef: id,
	title: id,
	durationSec: 120,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: ranged ? { ...EMPTY_SONG_PROFILE, ...RANGE, histogram: [1] } : EMPTY_SONG_PROFILE
});
const entry = (id: string, mediaId: string, i: number): QueueEntry => ({
	id,
	mediaId,
	singerId: `s-${id}`,
	status: 'queued',
	rotationSeq: i,
	addedAt: i + 1
});
const IDLE: PlaybackState = {
	currentEntryId: null,
	positionSec: 0,
	isPlaying: false,
	keyShift: 0,
	background: null,
	guideLevel: null
};
const facts = factsFor({
	roomId: 'r1',
	code: 'ABC123',
	viewer: undefined,
	tvStatus: 'ok',
	now: 0,
	cheers: EMPTY_CHEERS,
	songFailed: () => false,
	started: true,
	canKey: true,
	cap: 20,
	phase: WARMUP,
	recap: nothingSung(0)
});

test('AT-BE-11: a ranged song in the room carries its range; one without data, and a Surprise stub, carry none', () => {
	const ranged = media('ranged', true);
	const sync: Sync = {
		type: 'queue:sync',
		rev: 1,
		entries: [entry('a', 'ranged', 0), entry('b', 'flat', 1)],
		singers: [],
		media: [ranged, media('flat', false), surpriseStub({ id: 'c' }, ranged)],
		online: [],
		away: []
	};
	const songs = new Map(buildRoomSnapshot(sync, IDLE, facts).songs.map((s) => [s.id, s]));
	expect(songs.get('ranged')!.range).toEqual(RANGE);
	expect(rangeLabel(songs.get('ranged')!.range, 2)).toBe('E3 - A4');
	expect(songs.get('flat')).not.toHaveProperty('range');
	expect(songs.get(surpriseStubId('c'))).not.toHaveProperty('range');
});
