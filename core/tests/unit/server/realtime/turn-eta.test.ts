// ENC-API-027 (D-25): every waiting turn carries its place, round and etaMin from the shared `etaOf`, worked out on the
// server from the whole line. A reorder moves only the turns in the moved range. `etaOf` itself equals the prototype's
// numbers at every party.js moment in tests/unit/lib/party/derive.test.ts (ENC-ST-001).
import { expect, test } from 'bun:test';
import type { Media, PlaybackState, PublicSinger, QueueEntry } from '$lib/contract';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { diffSnapshots } from '$lib/server/realtime/room-diff';
import { factsFor, nothingSung, WARMUP } from './room-facts';

const MEDIA: Media[] = [180, 240, 120, 300, 200].map((durationSec, i) => ({
	id: `m${i}`,
	source: 'youtube',
	sourceRef: `r${i}`,
	title: `Song ${i}`,
	artist: `Artist ${i}`,
	durationSec,
	stemStatus: 'ready',
	instrumentalRef: `i/m${i}`
}));
const SINGERS: PublicSinger[] = ['Ana', 'Ben', 'Cy'].map((n, i) => ({
	id: `s${i}`,
	displayName: n,
	slot: 1,
	color: '#e5484d',
	joinedAt: 1_000 + i
}));
const entry = (id: string, singerId: string, mediaId: string, rotationSeq: number, status = 'queued'): QueueEntry =>
	({ id, singerId, mediaId, status, rotationSeq, addedAt: 0 }) as QueueEntry;

/** m0 on stage with 60 s left; then Ana m1, Ben m2, Ana again m3, Cy m4. No intro time. */
const LINE = (): QueueEntry[] => [
	entry('e0', 's2', 'm0', 0, 'playing'),
	entry('e1', 's0', 'm1', 1),
	entry('e2', 's1', 'm2', 2),
	entry('e3', 's0', 'm3', 3),
	entry('e4', 's2', 'm4', 4)
];
const PLAYING: PlaybackState = {
	currentEntryId: 'e0',
	positionSec: 120,
	isPlaying: true,
	keyShift: 0,
	background: null,
	guideLevel: null
};

function roomOf(entries: QueueEntry[]) {
	const sync: Sync = {
		type: 'queue:sync',
		rev: 1,
		entries,
		singers: SINGERS,
		media: MEDIA,
		online: SINGERS.map((s) => s.id),
		away: []
	};
	return buildRoomSnapshot(
		sync,
		PLAYING,
		factsFor({
			roomId: 'r1',
			code: 'ABC123',
			viewer: 's0',
			tvStatus: 'ok',
			now: 0,
			cheers: EMPTY_CHEERS,
			started: true,
			canKey: true,
			cap: 20,
			phase: WARMUP,
			recap: nothingSung(SINGERS.length)
		})
	);
}
const fields = (room: ReturnType<typeof roomOf>) =>
	room.turns.map((t) => ({ id: t.id, place: t.place, round: t.round, etaMin: t.etaMin }));

test('D-25: each turn has its place, round and minutes to start; a singer’s later turn has no place', () => {
	// 60 s left on stage; then 240 s (e1), 120 s (e2), 300 s (e3) ahead in turn.
	expect(fields(roomOf(LINE()))).toEqual([
		{ id: 'e1', place: 1, round: 1, etaMin: 1 },
		{ id: 'e2', place: 2, round: 1, etaMin: 5 },
		{ id: 'e3', place: null, round: 2, etaMin: 7 },
		// #5675: Cy is on stage, so this is Cy's 2nd pick by the fair count; its place is still Cy's first in line.
		{ id: 'e4', place: 4, round: 2, etaMin: 12 }
	]);
});

test('#5675: one singer with five songs carries rounds 1 to 5 (capped), each turn in line order', () => {
	const solo = [entry('e0', 's1', 'm0', 0, 'playing'), ...[1, 2, 3, 4, 5, 6].map((i) => entry(`a${i}`, 's0', 'm1', i))];
	const room = roomOf(solo);
	expect(room.turns.map((t) => t.round)).toEqual([1, 2, 3, 4, 5, 5]);
	expect(room.turns.map((t) => t.place)).toEqual([1, null, null, null, null, null]);
});

test('D-25: a reorder updates place and etaMin of the affected turns only', () => {
	const before = roomOf(LINE());
	// Cy's e4 moves up to second: e2 and e3 shift down; e1, ahead of the move, keeps its numbers.
	const moved = LINE().map((e) => (e.id === 'e4' ? { ...e, rotationSeq: 1.5 } : e));
	const after = roomOf(moved);
	const upserts = diffSnapshots(before, after)
		.filter((d) => d.type === 'turn.upsert')
		.map((d) => (d as Extract<typeof d, { type: 'turn.upsert' }>).turn.id);
	expect(upserts.sort()).toEqual(['e2', 'e3', 'e4']);
	expect(fields(after)).toEqual([
		{ id: 'e1', place: 1, round: 1, etaMin: 1 },
		{ id: 'e4', place: 2, round: 2, etaMin: 5 },
		// 60 + 240 + 200 = 500 s and + 120 = 620 s, rounded up.
		{ id: 'e2', place: 3, round: 1, etaMin: 9 },
		{ id: 'e3', place: null, round: 2, etaMin: 11 }
	]);
});
