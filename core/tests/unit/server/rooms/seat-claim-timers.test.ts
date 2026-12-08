// #3894: a claim seats the claimer's own live socket, so it starts no wait and books no sweep. Before, two tabs of
// one script taking turns moved the seat on every claim, and each claim booked two sweeps (15 s and 60 s), so pending
// timers grew with the claim rate, without bound inside each 60 s window.
import { expect, test } from 'bun:test';
import { TvSeats, tvIdOf } from '$lib/server/rooms/tv-seat';

const ROOM = 'room-1';
const cookie = (c: string) => `encore_tv=${c.padEnd(32, c)}`;

test('two tabs taking turns at "Make this the TV" do not pile up seat sweeps', () => {
	const now = 1_000_000;
	const timers: { at: number; run: () => void }[] = [];
	const seats = new TvSeats({
		load: () => null,
		save: () => {},
		now: () => now,
		schedule: (ms, run) => void timers.push({ at: now + ms, run }),
		announce: () => {},
		midSong: () => false,
		rescreen: () => {}
	});
	seats.connect(ROOM, 1, tvIdOf(cookie('a')));
	seats.connect(ROOM, 2, tvIdOf(cookie('b')));
	const before = timers.length;
	for (let i = 0; i < 500; i++) seats.claim(ROOM, i % 2 ? 1 : 2, false);
	// Every claim moved the seat to a screen that is open, so no holder is ever waited for.
	expect(seats.status(ROOM)).toBe('ok');
	// A sweep has nothing to do; at most one pair stays booked, however fast the tabs trade the seat.
	expect(timers.length - before).toBeLessThanOrEqual(2);
});
