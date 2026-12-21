// #4125: `room.boxAdmin` names the box admin by first name, from the same `people.adminName()` D-14's "Ask Ruth"
// reads; with no admin login it is absent, so the phone says "the box's admin".
import { test, expect } from 'bun:test';
import type { PlaybackState } from '$lib/contract';
import { buildRoomSnapshot, type RoomFacts, type Sync } from '$lib/server/realtime/room-snapshot';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { factsFor, nothingSung, WARMUP } from './room-facts';

const SYNC: Sync = { type: 'queue:sync', rev: 1, entries: [], singers: [], media: [], online: [], away: [] };
const IDLE: PlaybackState = {
	currentEntryId: null,
	positionSec: 0,
	isPlaying: false,
	keyShift: 0,
	background: null,
	guideLevel: null
};
const room = (boxAdmin?: string | null) => {
	const facts: RoomFacts = factsFor({
		roomId: 'r1',
		code: 'ABC123',
		viewer: undefined,
		tvStatus: 'ok',
		now: 0,
		cheers: EMPTY_CHEERS,
		boxAdmin: boxAdmin ?? null,
		started: true,
		canKey: true,
		cap: 20,
		phase: WARMUP,
		recap: nothingSung(0)
	});
	return buildRoomSnapshot(SYNC, IDLE, facts).room;
};

test('an admin login names the box admin by first name', () => {
	expect(room('Ruth Okafor').boxAdmin).toEqual({ firstName: 'Ruth' });
	expect(room('Sam').boxAdmin).toEqual({ firstName: 'Sam' });
	expect(room('  Ruth Okafor ').boxAdmin).toEqual({ firstName: 'Ruth' });
});

test('no admin login: no boxAdmin, so the phone falls back to its own words', () => {
	expect(room(null)).not.toHaveProperty('boxAdmin');
	expect(room()).not.toHaveProperty('boxAdmin');
	expect(room('')).not.toHaveProperty('boxAdmin');
	expect(room('   ')).not.toHaveProperty('boxAdmin');
});
