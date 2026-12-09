// T-14's copy clock (D-21): the words follow the main TV's relayed position, jump past 100 ms, hold after 5 s of no
// clock; the chip shows after 800 ms over 300 ms and goes after 600 ms under, or at once when the drift is unknown.
import { expect, test } from 'bun:test';
import {
	CLOCK_HOLD_MS,
	createDriftWatch,
	createFollowClock,
	DRIFT_OFF_MS,
	DRIFT_ON_MS,
	SETTLE_FRAMES,
	type Relayed
} from '$lib/tv/stage/followClock';
import { TRIM_OVER_SEC } from '$lib/tv/copy-clock';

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

/** 60 s at the real cadence: a relayed frame every 250 ms, a take every 100 ms, the TV `lead` s ahead of the room with
 *  random-sign jitter up to `jitter` s (seeded). Returns the takes and the words' error at the end, ms. */
function cadence(lead: number, jitter: number, seed: number) {
	const { s, clock, report } = rig();
	// mulberry32, in [-1, 1).
	let x = seed;
	const rand = () => {
		x = (x + 0x6d2b79f5) | 0;
		let t = Math.imul(x ^ (x >>> 15), 1 | x);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return (((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * 2 - 1;
	};
	let takes = 0;
	for (let ms = 0; ms < 60_000; ms += 100) {
		if (ms % 250 < 100) report(s.room + lead + jitter * rand());
		if (clock.take()) takes++;
		s.room += 0.1;
		s.core += 100;
		s.page += 100;
	}
	return { takes, endMs: Math.abs(clock.songSec() - (s.room + lead)) * 1000 };
}

test('#4226: jitter of either sign around no lead is never taken', () => {
	for (const jitter of [0.04, 0.06]) for (const seed of [1, 2, 3]) expect(cadence(0, jitter, seed).takes).toBe(0);
});

test('#4226: a TV a steady 60 ms behind is taken, onto the lead, through jitter', () => {
	for (const jitter of [0.02, 0.04])
		for (const seed of [1, 2, 3]) {
			const { takes, endMs } = cadence(-0.06, jitter, seed);
			// The lead once; at +-40 ms a second, smaller trim can follow.
			expect(takes).toBeGreaterThanOrEqual(1);
			expect(takes).toBeLessThanOrEqual(jitter > 0.02 ? 2 : 1);
			expect(endMs).toBeLessThan(TRIM_OVER_SEC * 1000);
		}
});

test('#4226: paused, the words keep their small offset', () => {
	const { s, clock } = rig();
	for (let i = 0; i < 2 * SETTLE_FRAMES; i++) {
		s.relayed = { clock: { entryId: 't1', positionSec: 9.94, serverAt: s.core }, at: s.page };
		clock.take();
		s.page += 250;
	}
	expect(clock.songSec()).toBeCloseTo(9.94);
	s.playing = false;
	for (let i = 0; i < 20; i++, s.page += 250) expect(clock.take()).toBe(false);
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
