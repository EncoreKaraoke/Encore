import { expect, it } from 'bun:test';
import { read } from '$test';
import { PLAYHEAD_ALIGN_SEC, SEEK_JUMP_SEC, seekPlan } from '$lib/tv/playhead-sync';

// guard: a reported position is either a real JUMP the master must follow or telemetry it must ignore. The
// guide rides inside the master as channels 2/3 of one file, so there is exactly ONE element and no drift
// governor — reported `currentTime` EXCLUDES each decoder's output latency, so comparing two elements reads
// "aligned" while the ear hears an offset. The last test guards that deletion.

it('seekPlan moves the master on a real jump', () => {
	for (const [from, to] of [
		[60, 0], // restart
		[10, 90], // scrub forward
		[90, 10], // scrub back
		[0, 30], // jump out of the intro
		[120, 118] // small but still a real jump (> SEEK_JUMP_SEC)
	] as const) {
		expect(seekPlan(from, to)).toBe(true);
	}
});

it('seekPlan ignores a sub-threshold position, so ~4Hz telemetry never fights the playhead', () => {
	for (const target of [10, 10.5, 11, 11.4, 9, 8.7]) {
		expect(seekPlan(10, target)).toBe(false);
	}
});

it('seekPlan uses the jump threshold as its boundary', () => {
	expect(seekPlan(10, 10 + SEEK_JUMP_SEC - 0.01)).toBe(false);
	expect(seekPlan(10, 10 + SEEK_JUMP_SEC + 0.01)).toBe(true);
});

it('seekPlan restarts a song playing under the jump threshold — the target-0 rewind is not telemetry', () => {
	// A `restart` sets the reported position to 0 while the song plays on, so from a currentTime UNDER
	// SEEK_JUMP_SEC the move |masterSec - 0| is below the telemetry threshold and the plain distance test never
	// rewinds. Positions keyed to the constants, so lowering SEEK_JUMP_SEC cannot route these through the
	// DISTANCE clause and leave the rule untested.
	for (const masterSec of [
		PLAYHEAD_ALIGN_SEC + 0.01, // just past the tolerance, the smallest real rewind
		SEEK_JUMP_SEC / 3,
		SEEK_JUMP_SEC / 2,
		SEEK_JUMP_SEC - 0.01
	]) {
		expect(seekPlan(masterSec, 0)).toBe(true);
	}
});

it('seekPlan does not read ordinary telemetry as a restart just because 0 is nearby', () => {
	// Telemetry can only report 0 when the song is genuinely at ~0, where moving is a no-op.
	expect(seekPlan(0, 0)).toBe(false);
	expect(seekPlan(PLAYHEAD_ALIGN_SEC / 2, 0)).toBe(false);
	expect(seekPlan(PLAYHEAD_ALIGN_SEC, 0)).toBe(false); // the > boundary
	// A NON-ZERO sub-threshold target separates the rule (`target === 0`) from the banned relaxation
	// (`target < SEEK_JUMP_SEC`), which would fire here.
	expect(seekPlan(0.9, 0.5)).toBe(false);
	expect(seekPlan(1.0, 0.4)).toBe(false);
});

it('seekPlan holds on a non-finite playhead or target rather than seeking on a guess', () => {
	// A NaN reaching `currentTime` throws.
	expect(seekPlan(NaN, 0)).toBe(false);
	expect(seekPlan(10, NaN)).toBe(false);
	expect(seekPlan(10, Infinity)).toBe(false);
});

it('the drift-governor module is gone, not merely unimported', () => {
	// A dangling `guide-sync.ts` would let a future edit re-import the governor and reopen the class.
	expect(() => read('src/lib/tv/guide-sync.ts')).toThrow();
});
