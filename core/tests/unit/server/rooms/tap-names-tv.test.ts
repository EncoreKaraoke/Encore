// D-02, option A (pending EncoreUI's design answer): a tap on a /tv names the room's TV only while both `screens` and
// `skip` are open, since the seat can end songs; otherwise the tap makes a stand-in.
import { test, expect } from 'bun:test';
import { tapNamesTv } from '$lib/server/rooms/room-gate';
import type { HostState, RoomControl } from '$lib/contract/roles';

const T0 = 1_700_000_000_000;
const host = (locks: RoomControl[], away?: { since: number; opensAt: number }): HostState => ({
	by: { singerId: 'host' },
	since: new Date(T0).toISOString(),
	locks,
	all: false,
	...(away && {
		away: { since: new Date(away.since).toISOString(), opensAt: new Date(away.opensAt).toISOString() }
	})
});

test('no host, or a host who locked neither: the tap names the TV', () => {
	expect(tapNamesTv(null, T0)).toBe(true);
	expect(tapNamesTv(host(['line', 'night']), T0)).toBe(true);
});

test('with `skip` locked the tap only stands in, as with `screens` locked or both', () => {
	expect(tapNamesTv(host(['skip']), T0)).toBe(false);
	expect(tapNamesTv(host(['screens']), T0)).toBe(false);
	expect(tapNamesTv(host(['screens', 'skip']), T0)).toBe(false);
	expect(tapNamesTv({ ...host([]), all: true }, T0)).toBe(false);
});

test("past a quiet host's opensAt the locks are open, so the tap names the TV again", () => {
	const away = { since: T0, opensAt: T0 + 180_000 };
	expect(tapNamesTv(host(['skip'], away), T0 + 179_999)).toBe(false);
	expect(tapNamesTv(host(['skip'], away), T0 + 180_000)).toBe(true);
});
