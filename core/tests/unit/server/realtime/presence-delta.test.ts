// ENC-API-026 (D-20): presence reaches the new client as `person.upsert` deltas. A closed socket reads away after
// 60 s, as ONE delta that carries the drop time; before then nothing is sent.
import { expect, test } from 'bun:test';
import type { PlaybackState, PublicSinger } from '$lib/contract';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { diffSnapshots } from '$lib/server/realtime/room-diff';
import { factsFor, nothingSung, WARMUP } from './room-facts';

const T0 = 1_700_000_000_000;
const SINGERS: PublicSinger[] = [
	{ id: 's1', displayName: 'Ana', slot: 1, joinedAt: T0 },
	{ id: 's2', displayName: 'Ben', slot: 2, joinedAt: T0 }
];
const IDLE: PlaybackState = {
	currentEntryId: null,
	positionSec: 0,
	isPlaying: false,
	keyShift: 0,
	background: null,
	guideLevel: null
};

function roomAt(p: PresenceTracker, now: number) {
	const m = p.evaluate({ now, graceMs: 90 * 60_000, hasPendingSongs: () => false, awayAfterMs: 60_000 });
	const sync: Sync = {
		type: 'queue:sync',
		rev: 1,
		entries: [],
		singers: SINGERS,
		media: [],
		online: m.here,
		away: m.away
	};
	return buildRoomSnapshot(
		sync,
		IDLE,
		factsFor({
			roomId: 'r1',
			code: 'ABC123',
			viewer: undefined,
			tvStatus: 'none',
			now,
			cheers: EMPTY_CHEERS,
			awaySince: (id) => p.awaySinceOf(id),
			started: true,
			canKey: true,
			cap: 20,
			phase: WARMUP,
			recap: nothingSung(m.here.length + m.away.length)
		})
	);
}

test('D-20: closing a socket marks the person away after 60 s and emits one person.upsert', () => {
	const p = new PresenceTracker();
	p.connect('s1');
	p.connect('s2');
	const before = roomAt(p, T0);
	p.disconnect('s1', T0);
	// Inside the minute the room is unchanged, so no delta goes out.
	expect(diffSnapshots(before, roomAt(p, T0 + 1_000))).toEqual([]);
	expect(diffSnapshots(before, roomAt(p, T0 + 59_999))).toEqual([]);
	const after = roomAt(p, T0 + 60_000);
	const d = diffSnapshots(before, after);
	expect(d).toEqual([{ type: 'person.upsert', person: expect.objectContaining({ singerId: 's1' }) }]);
	const ana = (d[0] as Extract<(typeof d)[number], { type: 'person.upsert' }>).person;
	expect([ana.here, ana.away, ana.awaySince]).toEqual([false, true, new Date(T0).toISOString()]);
	// Still away a minute later: nothing more to say.
	expect(diffSnapshots(after, roomAt(p, T0 + 120_000))).toEqual([]);
	// Back: one more upsert, and the drop time is gone.
	p.connect('s1');
	const back = diffSnapshots(after, roomAt(p, T0 + 121_000));
	expect(back).toHaveLength(1);
	expect(back[0]).toMatchObject({ type: 'person.upsert', person: { singerId: 's1', here: true, away: false } });
	expect((back[0] as { person: { awaySince?: string } }).person.awaySince).toBeUndefined();
});
