// #4136: the seat kept its holder across a core restart (`rooms.tv_seat`) but not the room's TV, so after a reboot
// `roomTv` was null for the rest of the night. A screen standing in for a TV that dropped then kept the seat when the TV
// came back, and the host's Remove could take the real TV out. The room's TV is now saved next to the holder.
import { expect, test } from 'bun:test';
import { TvSeats, tvIdOf, type TvSeatStore } from '$lib/server/rooms/tv-seat';

const ROOM = 'room-1';
const cookie = (c: string) => `encore_tv=${c.padEnd(32, c)}`;
const TV = tvIdOf(cookie('a'))!;
const GUEST = tvIdOf(cookie('b'))!;

/** One process's seats over the saved row; `tick` runs the timers due. */
function boot(saved: { holder: string | null; roomTv: string | null }, clock: { now: number }) {
	const timers: { at: number; run: () => void }[] = [];
	const store: TvSeatStore = {
		load: () => saved.holder,
		save: (_r, h) => void (saved.holder = h),
		loadRoomTv: () => saved.roomTv,
		saveRoomTv: (_r, tv) => void (saved.roomTv = tv),
		now: () => clock.now,
		schedule: (ms, run) => void timers.push({ at: clock.now + ms, run }),
		announce: () => {},
		midSong: () => false,
		rescreen: () => {}
	};
	const seats = new TvSeats(store);
	const tick = (ms: number) => {
		clock.now += ms;
		for (const t of timers.splice(0).sort((a, b) => a.at - b.at))
			if (t.at <= clock.now) t.run();
			else timers.push(t);
	};
	return { seats, tick };
}

/** The TV takes an empty room, then a guest's /tv opens; with `restart`, core reboots in between. The TV drops for
 *  70 s (past the grace and the slow-boot window), the guest stands in, and the TV comes back. */
function night(restart: boolean) {
	const saved = { holder: null as string | null, roomTv: null as string | null };
	const clock = { now: 1_000_000 };
	let { seats, tick } = boot(saved, clock);
	seats.connect(ROOM, 1, TV);
	if (restart) {
		({ seats, tick } = boot(saved, clock));
		seats.connect(ROOM, 1, TV);
	}
	seats.connect(ROOM, 2, GUEST);
	seats.disconnect(ROOM, 1);
	tick(70_000);
	const stoodIn = seats.holds(ROOM, 2);
	seats.connect(ROOM, 3, TV);
	return { stoodIn, back: seats.holds(ROOM, 3), roomTv: seats.roomTv(ROOM), saved };
}

test('the room TV is saved with the seat, and takes the seat back from a stand-in after a restart', () => {
	expect(night(false)).toMatchObject({ stoodIn: true, back: true, roomTv: TV });
	const after = night(true);
	expect(after).toMatchObject({ stoodIn: true, back: true, roomTv: TV });
	expect(after.saved.roomTv).toBe(TV);
});

test("a host's claim names the room's TV, and a restart keeps it", () => {
	const saved = { holder: null as string | null, roomTv: null as string | null };
	const clock = { now: 1_000_000 };
	const first = boot(saved, clock);
	first.seats.connect(ROOM, 1, TV);
	first.seats.connect(ROOM, 2, GUEST);
	first.seats.claim(ROOM, 2, true);
	expect(saved).toEqual({ holder: GUEST, roomTv: GUEST });
	const again = boot(saved, clock);
	again.seats.connect(ROOM, 1, GUEST);
	expect(again.seats.roomTv(ROOM)).toBe(GUEST);
});

test('after a restart, removing a stand-in gives the seat back to the room TV, which takes it on its return', () => {
	const saved = { holder: null as string | null, roomTv: null as string | null };
	const clock = { now: 1_000_000 };
	boot(saved, clock).seats.connect(ROOM, 1, TV);
	const { seats, tick } = boot(saved, clock); // core restarts; both screens come back
	seats.connect(ROOM, 1, TV);
	seats.connect(ROOM, 2, GUEST);
	seats.disconnect(ROOM, 1);
	tick(70_000);
	expect(seats.holds(ROOM, 2)).toBe(true); // the guest stands in
	seats.release(ROOM, GUEST); // the host's Remove, past its Undo
	// The seat waits for the room's TV, not for the next screen in: before #4136 it went to the guest's next open tab.
	expect({ guest: seats.holds(ROOM, 2), holder: saved.holder }).toEqual({ guest: false, holder: TV });
	seats.connect(ROOM, 3, TV);
	expect(seats.holds(ROOM, 3)).toBe(true);
});
