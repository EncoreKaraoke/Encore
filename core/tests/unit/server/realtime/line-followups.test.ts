// The Line's follow-ups on the snapshot: a room song's turn says so (the row's Everyone tag), a song past its making
// estimate says so (the sub-line's "Taking longer than usual"), and the room carries Up for grabs while nothing waits.
import { expect, test } from 'bun:test';
import type { Media, PlaybackState, PublicSinger, QueueEntry, UpForGrabsSong } from '$lib/contract';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { buildRoomSnapshot, type RoomFacts, type Sync } from '$lib/server/realtime/room-snapshot';
import { factsFor, nothingSung, WARMUP } from './room-facts';

const MEDIA: Media[] = [
	{ id: 'm0', source: 'youtube', sourceRef: 'r0', title: 'Making', durationSec: 180 },
	{ id: 'm1', source: 'youtube', sourceRef: 'r1', title: 'Ready', durationSec: 180, status: 'ready', stemsRef: 'x' }
] as Media[];
const SINGERS: PublicSinger[] = [{ id: 's0', displayName: 'Ana', slot: 1, joinedAt: 1_000 }];
const IDLE: PlaybackState = {
	currentEntryId: null,
	positionSec: 0,
	isPlaying: false,
	keyShift: 0,
	background: null,
	guideLevel: null
};

function snap(entries: Partial<QueueEntry>[], extra: Partial<Sync> = {}, facts: Partial<RoomFacts> = {}) {
	const sync: Sync = {
		type: 'queue:sync',
		rev: 1,
		entries: entries.map((e, i) => ({
			id: `e${i}`,
			singerId: 's0',
			mediaId: 'm0',
			status: 'queued',
			rotationSeq: i,
			addedAt: 0,
			...e
		})) as QueueEntry[],
		singers: SINGERS,
		media: MEDIA,
		online: ['s0'],
		away: [],
		...extra
	};
	const base = { roomId: 'r1', code: 'ABC123', viewer: 's0', tvStatus: 'ok', now: 0, cheers: EMPTY_CHEERS } as const;
	return buildRoomSnapshot(
		sync,
		IDLE,
		factsFor({ ...base, started: true, canKey: true, cap: 20, phase: WARMUP, recap: nothingSung(1), ...facts })
	);
}

test('D-12: a room song`s turn carries forRoom; any other turn has no flag', () => {
	const [room, solo] = snap([{ forRoom: true }, {}]).turns;
	expect(room?.forRoom).toBe(true);
	expect(solo).not.toHaveProperty('forRoom');
});

test('a song still being made with a step past its estimate is overdue; on time, or no step late, is not', () => {
	expect(snap([{}], {}, { songOverdue: () => true }).turns[0]?.overdue).toBe(true);
	expect(snap([{}], {}, { songOverdue: () => false }).turns[0]).not.toHaveProperty('overdue');
	expect(snap([{}]).turns[0]).not.toHaveProperty('overdue');
});

test('#5160: a song being made carries its whole minutes to ready; unknown or overdue carries none', () => {
	expect(snap([{}], {}, { songReadySec: () => 410 }).turns[0]?.readyMin).toBe(7);
	expect(snap([{}], {}, { songReadySec: () => 10 }).turns[0]?.readyMin).toBe(1);
	expect(snap([{}], {}, { songReadySec: () => null }).turns[0]).not.toHaveProperty('readyMin');
	const late = snap([{}], {}, { songReadySec: () => 410, songOverdue: () => true }).turns[0];
	expect(late).not.toHaveProperty('readyMin');
	expect(late?.overdue).toBe(true);
});

test('#1535: Up for grabs rides the room as songs a line.add takes; none to offer leaves it off', () => {
	const offered: UpForGrabsSong[] = [{ mediaId: 'm1', title: 'Ready', artist: 'Band' }];
	expect(snap([], { upForGrabs: offered }).room.upForGrabs).toEqual([{ songId: 'm1', title: 'Ready', artist: 'Band' }]);
	expect(snap([]).room).not.toHaveProperty('upForGrabs');
	expect(snap([], { upForGrabs: [] }).room).not.toHaveProperty('upForGrabs');
});
