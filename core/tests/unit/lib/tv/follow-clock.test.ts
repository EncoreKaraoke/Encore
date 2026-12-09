// T-14's copy clock (D-21): the words follow the main TV's relayed position, jump past 100 ms, hold after 5 s of no
// clock; the chip shows after 800 ms over 300 ms and goes after 600 ms under, or at once when the drift is unknown.
import { expect, test } from 'bun:test';
import {
	CLOCK_HOLD_MS,
	createDriftWatch,
	createFollowClock,
	DRIFT_OFF_MS,
	DRIFT_ON_MS,
	SETTLE_MS,
	type Relayed
} from '$lib/tv/stage/followClock';

function rig() {
	const s = { room: 10, playing: true, core: 1_000_000, page: 5_000, relayed: null as Relayed | null, turn: 't1' };
	const clock = createFollowClock({
		base: {
			songSec: () => s.room,
			get playing() {
				return s.playing;
			}
		},
		relayed: () => s.relayed,
		turnId: () => s.turn,
		core: () => s.core,
		page: () => s.page
	});
	/** The TV reports `sec` now. */
	const report = (sec: number, entryId = 't1') =>
		(s.relayed = { clock: { entryId, positionSec: sec, serverAt: s.core }, at: s.page });
	return { s, clock, report };
}

test('no relayed clock: the room playhead, no drift', () => {
	const { clock } = rig();
	expect(clock.take()).toBe(false);
	expect(clock.songSec()).toBe(10);
	expect(clock.driftMs()).toBeNull();
});

test('a TV 600 ms behind: drift 600, the words jump to it; 50 ms is left alone', () => {
	const { clock, report } = rig();
	report(9.4);
	expect(clock.driftMs()).toBeCloseTo(600);
	expect(clock.take()).toBe(true);
	expect(clock.songSec()).toBeCloseTo(9.4);
	expect(clock.take()).toBe(false);
	report(9.35);
	expect(clock.take()).toBe(false);
	expect(clock.songSec()).toBeCloseTo(9.4);
});

test('#4226: a TV a steady 60 ms behind is taken after 500 ms; jitter of both signs never is', () => {
	const { s, clock, report } = rig();
	report(9.94);
	expect(clock.take()).toBe(false);
	s.page += SETTLE_MS - 100;
	expect(clock.take()).toBe(false);
	s.page += 100;
	expect(clock.take()).toBe(true);
	expect(clock.songSec()).toBeCloseTo(9.94);
	// 60 ms either side, flipping each read: the words stay where they are.
	for (let i = 0; i < 20; i++) {
		s.page += 100;
		report(i % 2 ? 9.88 : 10);
		expect(clock.take()).toBe(false);
	}
	expect(clock.songSec()).toBeCloseTo(9.94);
});

test("another turn's clock is not followed", () => {
	const { clock, report } = rig();
	report(3, 'old');
	expect(clock.driftMs()).toBeNull();
	expect(clock.take()).toBe(false);
	expect(clock.songSec()).toBe(10);
});

test('no clock for 5 s holds the line, drift unknown; a new one lets it go', () => {
	const { s, clock, report } = rig();
	report(9.4);
	clock.take();
	s.page += CLOCK_HOLD_MS + 1;
	s.room = 15;
	expect(clock.take()).toBe(false);
	expect(clock.playing).toBe(false);
	expect(clock.driftMs()).toBeNull();
	const at = clock.songSec();
	s.room = 16;
	expect(clock.songSec()).toBe(at);
	report(15.9);
	expect(clock.take()).toBe(true);
	expect(clock.playing).toBe(true);
});

test('the chip: on after 800 ms over 300 ms, off after 600 ms under, at once when unknown', () => {
	const said: boolean[] = [];
	const watch = createDriftWatch((on) => said.push(on));
	watch(600, 0);
	watch(600, DRIFT_ON_MS - 1);
	expect(said).toEqual([]);
	watch(600, DRIFT_ON_MS);
	expect(said).toEqual([true]);
	watch(150, 2000);
	watch(150, 2000 + DRIFT_OFF_MS - 1);
	expect(said).toEqual([true]);
	watch(150, 2000 + DRIFT_OFF_MS);
	expect(said).toEqual([true, false]);
	// A blip under the line does not take the chip away, nor a blip over bring it.
	watch(600, 4000);
	watch(600, 4000 + DRIFT_ON_MS);
	watch(150, 5000);
	watch(600, 5100);
	watch(600, 5100 + DRIFT_OFF_MS);
	expect(said).toEqual([true, false, true]);
	watch(null, 6000);
	expect(said).toEqual([true, false, true, false]);
	// 150 ms never shows it.
	const quiet: boolean[] = [];
	const w2 = createDriftWatch((on) => quiet.push(on));
	for (let t = 0; t < 5000; t += 100) w2(150, t);
	expect(quiet).toEqual([]);
});
