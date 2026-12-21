// "Surprise song" (#1463) on the new screens: the singer's own view of the turn says it is a surprise, so My pick's ⋯
// (G-21) can offer to take it back; nobody else's view says so (they get the song as a stub, surprise.ts).
import { expect, test } from 'bun:test';
import type { Media, PlaybackState, PublicSinger, QueueEntry } from '$lib/contract';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { factsFor, nothingSung, WARMUP } from './room-facts';

const MEDIA: Media[] = [{ id: 'm0', source: 'youtube', sourceRef: 'r0', title: 'Song', durationSec: 180 }] as Media[];
const SINGERS: PublicSinger[] = ['Ana', 'Ben'].map((n, i) => ({
	id: `s${i}`,
	displayName: n,
	slot: 1,
	color: '#e5484d',
	joinedAt: 1_000 + i
}));
const IDLE: PlaybackState = {
	currentEntryId: null,
	positionSec: 0,
	isPlaying: false,
	keyShift: 0,
	background: null,
	guideLevel: null
};

function turnsFor(viewer: string, surprise: boolean) {
	const entry = { id: 'e0', singerId: 's0', mediaId: 'm0', status: 'queued', rotationSeq: 0, addedAt: 0, surprise };
	const sync: Sync = {
		type: 'queue:sync',
		rev: 1,
		entries: [entry as QueueEntry],
		singers: SINGERS,
		media: MEDIA,
		online: ['s0', 's1'],
		away: []
	};
	return buildRoomSnapshot(
		sync,
		IDLE,
		factsFor({
			roomId: 'r1',
			code: 'ABC123',
			viewer,
			tvStatus: 'ok',
			now: 0,
			cheers: EMPTY_CHEERS,
			started: true,
			canKey: true,
			cap: 20,
			phase: WARMUP,
			recap: nothingSung(2)
		})
	).turns;
}

test('#1463: the singer sees their own surprise; another viewer, and a turn that is no surprise, carry no flag', () => {
	expect(turnsFor('s0', true)[0]?.surprise).toBe(true);
	expect(turnsFor('s1', true)[0]?.surprise).toBeUndefined();
	expect(turnsFor('s0', false)[0]).not.toHaveProperty('surprise');
});
