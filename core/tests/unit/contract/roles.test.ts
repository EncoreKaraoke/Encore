// canRoom(), the one room-control decision (03 §1.5, D-02, D-40). QA-15.
import { test, expect, describe } from 'bun:test';
import { canRoom, ROOM_CONTROLS, type HostState } from '$lib/contract';

const me = { singerId: 'me' };
const T = Date.parse('2026-12-03T20:00:00Z');
const host = (over: Partial<HostState> = {}): HostState => ({
	by: { singerId: 'alex' },
	since: '2026-12-03T19:00:00Z',
	locks: [],
	all: false,
	...over
});

describe('canRoom (QA-15)', () => {
	test('no host: every control is open to everyone', () => {
		for (const c of ROOM_CONTROLS) expect(canRoom(me, { host: null }, c, T)).toBe('yes');
	});

	test('host is me: every control is mine, even locked or all', () => {
		const h = host({ by: { singerId: 'me' }, locks: ['skip'], all: true });
		for (const c of ROOM_CONTROLS) expect(canRoom(me, { host: h }, c, T)).toBe('yes');
	});

	test('host is someone else, nothing locked: taking host locks nothing', () => {
		for (const c of ROOM_CONTROLS) expect(canRoom(me, { host: host() }, c, T)).toBe('yes');
	});

	test('host is someone else with one control locked: only that control is locked', () => {
		const room = { host: host({ locks: ['skip'] }) };
		expect(canRoom(me, room, 'skip', T)).toBe('locked');
		expect(canRoom(me, room, 'line', T)).toBe('yes');
	});

	test('Lock everything locks every control, keeping the single locks underneath', () => {
		const h = host({ locks: ['skip'], all: true });
		for (const c of ROOM_CONTROLS) expect(canRoom(me, { host: h }, c, T)).toBe('locked');
		expect(h.locks).toEqual(['skip']);
	});

	test('host away: locks hold before opensAt and lift at and past it', () => {
		const away = { since: '2026-12-03T19:55:00Z', opensAt: '2026-12-03T20:00:00Z' };
		const room = { host: host({ locks: ['skip'], all: true, away }) };
		expect(canRoom(me, room, 'skip', T - 1)).toBe('locked');
		expect(canRoom(me, room, 'skip', T)).toBe('yes');
		expect(canRoom(me, room, 'line', T + 60_000)).toBe('yes');
	});
});
