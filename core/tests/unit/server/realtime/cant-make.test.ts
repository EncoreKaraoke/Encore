// No dead ends (D-11, D-12): a song whose making failed reads `cant` and its turn `failed`, in the room snapshot the new
// screens and the TV read; with no maker a song still to be made is `held`. Before, both read `prep` / `preparing`.
import { expect, test } from 'bun:test';
import { EMPTY_SONG_PROFILE, type Media, type PlaybackState, type QueueEntry } from '$lib/contract';
import { buildRoomSnapshot, type RoomFacts, type Sync } from '$lib/server/realtime/room-snapshot';
import { songOf } from '$lib/server/songs/song-of';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { nextUpOf } from '$lib/party/derive';
import { factsFor, nothingSung, WARMUP } from './room-facts';

const media = (id: string, ready: boolean): Media => ({
	id,
	source: 'youtube',
	sourceRef: id,
	title: id,
	durationSec: 120,
	stemStatus: ready ? 'ready' : 'none',
	lyricsStatus: ready ? 'ready' : 'none',
	...(ready && { instrumentalRef: `derived/stems/${id}-instrumental.flac` }),
	songProfile: EMPTY_SONG_PROFILE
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
const sync = (canMake?: boolean): Sync => ({
	type: 'queue:sync',
	rev: 1,
	entries: [entry('a', 'bad', 0), entry('b', 'slow', 1), entry('c', 'good', 2)],
	singers: [],
	media: [media('bad', false), media('slow', false), media('good', true)],
	online: [],
	away: [],
	...(canMake !== undefined && { canMake })
});
const facts = (failed: string[]): RoomFacts =>
	factsFor({
		roomId: 'r1',
		code: 'ABC123',
		viewer: undefined,
		tvStatus: 'ok',
		now: 0,
		cheers: EMPTY_CHEERS,
		songFailed: (id) => failed.includes(id),
		started: true,
		canKey: true,
		cap: 20,
		phase: WARMUP,
		recap: nothingSung(0)
	});

test('songOf: a failed making is cant only while the song isn’t ready; asked only then', () => {
	let asked = 0;
	const failed = () => (asked++, true);
	expect(songOf(media('x', false), failed).state).toBe('cant');
	expect(songOf(media('x', true), failed).state).toBe('ready');
	expect(asked).toBe(1);
	expect(songOf(media('x', false)).state).toBe('prep');
});

test('a turn on a song that can’t be made is failed; the others keep their states', () => {
	const s = buildRoomSnapshot(sync(true), IDLE, facts(['bad']));
	const state = (id: string) => s.songs.find((x) => x.id === id)?.state;
	const status = (id: string) => s.turns.find((t) => t.id === id)?.status;
	expect([state('bad'), state('slow'), state('good')]).toEqual(['cant', 'prep', 'ready']);
	expect([status('a'), status('b'), status('c')]).toEqual(['failed', 'preparing', 'queued']);
	// Never named Up next: it can't start.
	const turns = new Map(s.turns.map((t) => [t.id, t]));
	expect(nextUpOf(['a', 'b', 'c'], turns, null)?.turnId).toBe('b');
});

test('no maker: a song still to be made is held, a failed one stays cant', () => {
	const s = buildRoomSnapshot(sync(false), IDLE, facts(['bad']));
	const status = (id: string) => s.turns.find((t) => t.id === id)?.status;
	expect([status('a'), status('b'), status('c')]).toEqual(['failed', 'held', 'queued']);
});
