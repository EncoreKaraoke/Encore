// #3810: the playhead every surface reads, the phone's and the TV's (`playheadSec`), as one rule: it moves only while the
// song plays, holds exactly on its anchor otherwise, and never runs behind the anchor nor past the song's end. A pure
// function of the anchor and a clock, so a backgrounded tab (throttled or stopped rAF) has no loop-carried state to lose.
import { expect, spyOn, test } from 'bun:test';
import { playheadRuns, playheadSec, type PlayheadAnchor } from '$lib/playhead';

const T0 = Date.parse('2026-12-08T21:00:00Z');
const head = (over: Partial<PlayheadAnchor> & { anchoredAtMs?: number } = {}): PlayheadAnchor => {
	const { anchoredAtMs = T0, ...rest } = over;
	return {
		state: 'playing',
		positionSec: 10,
		positionAt: new Date(anchoredAtMs).toISOString(),
		durationSec: 0,
		...rest
	};
};

test('it moves only while the song plays: an intro, a pause and a failed song hold it', () => {
	for (const state of ['playing', 'instrumental']) {
		expect(playheadRuns(state)).toBe(true);
		expect(playheadSec(head({ state }), T0 + 3_000)).toBe(13);
	}
	for (const state of ['intro', 'paused', 'failed']) {
		expect(playheadRuns(state)).toBe(false);
		expect(playheadSec(head({ state }), T0 + 3_000)).toBe(10);
	}
});

// PATH INDEPENDENCE is the detector for "derived state accumulated instead of computed": reaching the same
// authoritative position by different histories must draw the same place. The defocus-while-paused defect
// is exactly a path that reaches position P but draws position 0.
test('held: the position is the anchor exactly, whatever the history or the clock', () => {
	const P = 42.5;
	const held = (anchoredAtMs: number, clockMs: number) =>
		playheadSec(head({ state: 'paused', positionSec: P, anchoredAtMs }), clockMs);
	// Paused after playing (a long backgrounded gap), after a seek (no gap), and from a clock far in the future.
	const draws = [held(1_000, 999_999), held(500_000, 500_000), held(0, 10_000_000)];
	expect(draws).toEqual([P, P, P]);
	for (const [a, c] of [
		[0, 0],
		[0, 60_000],
		[1_000, 0],
		[999_999, 1],
		[1, 999_999]
	] as const)
		expect(held(a, c)).toBe(P);
});

test('playing: it extrapolates from the anchor by the time since, and never runs behind the anchor', () => {
	expect(playheadSec(head({ anchoredAtMs: 5_000 }), 8_000)).toBe(13);
	expect(playheadSec(head({ anchoredAtMs: 5_000 }), 5_000)).toBe(10);
	// A clock reading before the anchor (a backwards jump) must not pull the reel back: the floor is the anchor.
	expect(playheadSec(head({ positionSec: 30, anchoredAtMs: 9_000 }), 1_000)).toBe(30);
});

test('it stops at the song’s end (a room with no TV reporting never counts on past it), and 0 is no length', () => {
	expect(playheadSec(head({ durationSec: 12 }), T0 + 500_000)).toBe(12);
	expect(playheadSec(head({ durationSec: 0 }), T0 + 5_000)).toBe(15);
	expect(playheadSec(head({ positionSec: -2, state: 'paused' }), T0)).toBe(0);
	expect(playheadSec(null, T0)).toBe(0);
});

test('an anchor is parsed once, not at every read of the clock; a new anchor is parsed again', () => {
	const parse = spyOn(Date, 'parse');
	try {
		const a = head({ anchoredAtMs: 1_000 });
		for (let ms = 2_000; ms < 12_000; ms += 250) playheadSec(a, ms);
		expect(parse).toHaveBeenCalledTimes(1);
		expect(playheadSec(head({ positionSec: 20, anchoredAtMs: 4_000 }), 5_000)).toBe(21);
		expect(parse).toHaveBeenCalledTimes(2);
	} finally {
		parse.mockRestore();
	}
});

// Why a caller must re-anchor on resume: a paused <audio> fires no `ontimeupdate`, so an anchor captured only from
// `positionSec` freezes at the pause, and on resume the whole pause is added to the drawn position. The function is
// right; the size of a stale anchor's error is what this pins, unbounded in the pause length.
test('a stale anchor adds the WHOLE pause to the drawn position on resume', () => {
	const pausedAtMs = 100_000;
	const pause = 30_000;
	expect(playheadSec(head({ positionSec: 42, anchoredAtMs: pausedAtMs }), pausedAtMs + pause)).toBe(72);
	expect(playheadSec(head({ positionSec: 42, anchoredAtMs: pausedAtMs + pause }), pausedAtMs + pause)).toBe(42);
	for (const ms of [1_000, 60_000, 600_000]) expect(playheadSec(head({ anchoredAtMs: 0 }), ms) - 10).toBe(ms / 1000);
});
