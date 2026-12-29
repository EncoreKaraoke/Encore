// #6237: "You're up after this" is the told phones' own `me.upAfter`, so a reconnect's snapshot has it again and a
// line change that moves the turn takes it back with a `me.patch`.
import { test, expect } from 'bun:test';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { diffSnapshots } from '$lib/server/realtime/room-diff';
import { phoneRoomOf } from '$lib/server/realtime/phone-view';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { AuthoritativeState } from '$lib/server/state/store';
import type { PublicSinger } from '$lib/contract';
import type { RoomFacts } from '$lib/server/realtime/room-snapshot';
import { factsFor, nothingSung, WARMUP } from './room-facts';

const SINGERS: PublicSinger[] = ['maya', 'theo', 'ana'].map((id, i) => ({
	id,
	displayName: id,
	slot: 1,
	color: '#e5484d',
	joinedAt: 1_000 + i
}));
const sync: Sync = { type: 'queue:sync', rev: 1, entries: [], singers: SINGERS, media: [], online: ['maya', 'theo'] };
const up = { turnId: 't2', afterTurnId: 't1', to: ['maya', 'theo'] };
// Not a literal, so it fits phoneRoomOf's options on main and on nextgen/wide, whose options also take `joined`.
const VIEW = { endHeld: false, joined: true };
const snap = (viewer: string | undefined, upAfter: RoomFacts['upAfter']) =>
	phoneRoomOf(
		buildRoomSnapshot(
			sync,
			new AuthoritativeState().playback,
			factsFor({
				roomId: 'r1',
				code: 'ABC123',
				viewer,
				tvStatus: 'ok',
				now: 1_800_000_000_000,
				cheers: EMPTY_CHEERS,
				phase: WARMUP,
				started: true,
				canKey: true,
				cap: 20,
				recap: nothingSung(3),
				upAfter
			})
		),
		VIEW
	);

test('only the phones told have me.upAfter, without the list of who', () => {
	expect(snap('maya', up).me.upAfter).toEqual({ turnId: 't2', afterTurnId: 't1' });
	expect(snap('theo', up).me.upAfter).toEqual({ turnId: 't2', afterTurnId: 't1' });
	// Null, not absent, on every other singer: a resume merges `me`, so a missing key would keep a stale one.
	expect(snap('ana', up).me.upAfter).toBeNull();
	expect(snap(undefined, up).me.upAfter).toBeUndefined();
	expect(snap('maya', null).me.upAfter).toBeNull();
});

test('it comes as a me.patch, and goes as one with null', () => {
	expect(diffSnapshots(snap('maya', null), snap('maya', up))).toContainEqual({
		type: 'me.patch',
		patch: { upAfter: { turnId: 't2', afterTurnId: 't1' } }
	});
	expect(diffSnapshots(snap('maya', up), snap('maya', null))).toContainEqual({
		type: 'me.patch',
		patch: { upAfter: null }
	});
	expect(diffSnapshots(snap('ana', null), snap('ana', up))).toEqual([]);
});
