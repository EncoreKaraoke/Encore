// D-02, DL-BLD-65: a tap on a /tv takes the seat (and names the room's TV) only while both `screens` and `skip` are
// open and anyone may skip, since the seat can end songs; otherwise the tab stays a copy.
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

test('no host, or a host who locked neither, and anyone may skip: the tap takes the seat', () => {
	expect(tapNamesTv(null, T0, 'everyone')).toBe(true);
	expect(tapNamesTv(host(['line', 'night']), T0, 'everyone')).toBe(true);
});

test('with `skip` locked the tap takes nothing, as with `screens` locked, both, or everything', () => {
	expect(tapNamesTv(host(['skip']), T0, 'everyone')).toBe(false);
	expect(tapNamesTv(host(['screens']), T0, 'everyone')).toBe(false);
	expect(tapNamesTv(host(['screens', 'skip']), T0, 'everyone')).toBe(false);
	expect(tapNamesTv({ ...host([]), all: true }, T0, 'everyone')).toBe(false);
});

test('DL-BLD-65: with only the singer allowed to skip, the tap takes nothing, host or not', () => {
	expect(tapNamesTv(null, T0, 'singer')).toBe(false);
	expect(tapNamesTv(host([]), T0, 'singer')).toBe(false);
});

test("past a quiet host's opensAt the locks are open, so the tap takes the seat again", () => {
	const away = { since: T0, opensAt: T0 + 180_000 };
	expect(tapNamesTv(host(['skip'], away), T0 + 179_999, 'everyone')).toBe(false);
	expect(tapNamesTv(host(['skip'], away), T0 + 180_000, 'everyone')).toBe(true);
});
