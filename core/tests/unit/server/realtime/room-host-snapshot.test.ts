// D-02 in the room snapshot: `room.host`, `me.isHost`, `person.isHost` and `me.capabilities` from the same canRoom()
// the server decides with, and Take host / a lock reaching every phone as room and me patches.
import { test, expect } from 'bun:test';
import type { PlaybackState, PublicSinger } from '$lib/contract';
import type { HostState } from '$lib/contract/roles';
import { buildRoomSnapshot, type RoomFacts, type Sync } from '$lib/server/realtime/room-snapshot';
import { diffSnapshots } from '$lib/server/realtime/room-diff';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { factsFor, nothingSung, WARMUP } from './room-facts';

const T0 = 1_700_000_000_000;
const SINGERS: PublicSinger[] = ['Maya', 'Ana'].map((n, i) => ({
	id: `s${i}`,
	displayName: n,
	slot: 1,
	color: '#e5484d',
	joinedAt: 1_000 + i
}));
const SYNC: Sync = {
	type: 'queue:sync',
	rev: 1,
	entries: [],
	singers: SINGERS,
	media: [],
	online: ['s0', 's1'],
	away: []
};
const IDLE: PlaybackState = {
	currentEntryId: null,
	positionSec: 0,
	isPlaying: false,
	keyShift: 0,
	background: null,
	guideLevel: null
};
const facts = (viewer: string | undefined, host: HostState | null): RoomFacts =>
	factsFor({
		roomId: 'r1',
		code: 'ABC123',
		viewer,
		tvStatus: 'ok',
		now: T0,
		cheers: EMPTY_CHEERS,
		host,
		started: true,
		canKey: true,
		cap: 20,
		phase: WARMUP,
		recap: nothingSung(2)
	});
const hostedBy = (singerId: string, locks: HostState['locks'] = []): HostState => ({
	by: { singerId },
	since: new Date(T0).toISOString(),
	locks,
	all: false
});
const snap = (viewer: string | undefined, host: HostState | null) => buildRoomSnapshot(SYNC, IDLE, facts(viewer, host));

test('no host: room.host is null, nobody is host, and every control is yes', () => {
	const s = snap('s1', null);
	expect(s.room.host).toBeNull();
	expect(s.me.isHost).toBe(false);
	expect(s.people.every((p) => !p.isHost)).toBe(true);
	expect(Object.values(s.me.capabilities).every((c) => c === 'yes')).toBe(true);
});

test('with a host and `skip` locked: the host reads yes everywhere, a guest reads skip locked', () => {
	const host = hostedBy('s0', ['skip']);
	const mine = snap('s0', host);
	expect(mine.room.host).toEqual(host);
	expect(mine.me.isHost).toBe(true);
	expect(Object.values(mine.me.capabilities).every((c) => c === 'yes')).toBe(true);
	expect(mine.people.find((p) => p.singerId === 's0')?.isHost).toBe(true);

	const theirs = snap('s1', host);
	expect(theirs.me.isHost).toBe(false);
	expect(theirs.me.capabilities.skip).toBe('locked');
	expect(theirs.me.capabilities.line).toBe('yes');
	expect(theirs.people.find((p) => p.singerId === 's1')?.isHost).toBe(false);
});

test('Take host and then a lock reach a guest as a room.patch with the host and a me.patch with its capabilities', () => {
	const before = snap('s1', null);
	const taken = snap('s1', hostedBy('s0'));
	const onTake = diffSnapshots(before, taken);
	expect(onTake).toContainEqual({ type: 'room.patch', patch: { host: hostedBy('s0') } });
	// Taking host locks nothing, so the guest's capabilities are unchanged.
	expect(onTake.some((d) => d.type === 'me.patch')).toBe(false);

	const locked = snap('s1', hostedBy('s0', ['skip']));
	const onLock = diffSnapshots(taken, locked);
	expect(onLock).toContainEqual({ type: 'room.patch', patch: { host: hostedBy('s0', ['skip']) } });
	expect(onLock.find((d) => d.type === 'me.patch')).toMatchObject({ patch: { capabilities: { skip: 'locked' } } });
});
