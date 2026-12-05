// guard: the lyrics reel draws from a PURE function of the playback position, so a backgrounded tab
// (throttled/stopped rAF) has no loop-carried state to lose. See lyrics-position.ts for the purity rule.
import { test, expect } from 'bun:test';
import { drawPosition } from '$lib/playhead';

// PATH INDEPENDENCE is the detector for "derived state accumulated instead of computed": reaching the same
// authoritative position by different histories must draw the same place. The defocus-while-paused defect
// is exactly a path that reaches position P but draws position 0.

test('paused: the drawn position is the authoritative position, independent of history', () => {
	const P = 42.5;
	// paused after playing up to P (a big wall-clock gap while backgrounded)…
	const viaPlaythenPause = drawPosition({ positionSec: P, playing: false, anchoredAtMs: 1_000, nowMs: 999_999 });
	// …after seeking straight to P (no elapsed wall time)…
	const viaSeek = drawPosition({ positionSec: P, playing: false, anchoredAtMs: 500_000, nowMs: 500_000 });
	// …and backgrounded and returned, where the rAF loop never ran and "now" is far in the future.
	const viaBackground = drawPosition({ positionSec: P, playing: false, anchoredAtMs: 0, nowMs: 10_000_000 });
	expect(viaPlaythenPause).toBe(P);
	expect(viaSeek).toBe(P);
	expect(viaBackground).toBe(P);
	// All three draw the identical offset, and it is never 0 (the top-of-reel snap).
	expect(new Set([viaPlaythenPause, viaSeek, viaBackground]).size).toBe(1);
});

test('paused: no wall-clock reading can move the drawn position off the anchor', () => {
	const P = 17;
	// Paused output must be P for every clock pair.
	for (const [anchoredAtMs, nowMs] of [
		[0, 0],
		[0, 60_000],
		[1000, 0],
		[999_999, 1],
		[1, 999_999]
	] as const) {
		expect(drawPosition({ positionSec: P, playing: false, anchoredAtMs, nowMs })).toBe(P);
	}
});

test('playing: extrapolates forward from the anchor by the elapsed wall time', () => {
	expect(drawPosition({ positionSec: 10, playing: true, anchoredAtMs: 5_000, nowMs: 8_000 })).toBe(13);
	// At the instant of the anchor, draw the anchor exactly.
	expect(drawPosition({ positionSec: 10, playing: true, anchoredAtMs: 5_000, nowMs: 5_000 })).toBe(10);
});

test('playing: the elapsed term is floored at 0 so the draw position never dips below the anchor', () => {
	// A clock reading BEFORE the anchor (a backwards jump) must not pull the reel back: the floor is the anchor, never 0.
	expect(drawPosition({ positionSec: 30, playing: true, anchoredAtMs: 9_000, nowMs: 1_000 })).toBe(30);
});

// ── why the anchor must be re-captured on resume ─────────────────────────────────────────────────
//
// `drawPosition` is pure and correct; the defect this pins is the CALLER'S dependency set, which no pure
// function can be handed and — as docs/FRONTEND.md#a-dependency-set-is-not-a-value says of the only
// reactivity defect this tree has shipped twice — no unit test can check directly. What CAN be pinned is
// the arithmetic that makes a stale anchor catastrophic rather than merely imprecise, so the next person to
// write one of these effects can see the size of the mistake.
//
// The shape: a paused <audio> fires no `ontimeupdate`, so `positionSec` stops arriving and an anchor
// captured in an effect reading only `positionSec` freezes at the last pre-pause tick. The rAF/interval
// that writes `nowMs` DOES read `playing`, so it restarts on resume — and the gap between the two is the
// entire pause.

test('a stale anchor adds the WHOLE pause to the drawn position on resume', () => {
	const positionSec = 42;
	const pausedAtMs = 100_000;
	const pauseLengthMs = 30_000;

	// Resumed: the clock restarted, but the anchor is still the moment playback stopped.
	const stale = drawPosition({
		positionSec,
		playing: true,
		anchoredAtMs: pausedAtMs,
		nowMs: pausedAtMs + pauseLengthMs
	});
	expect(stale).toBe(positionSec + pauseLengthMs / 1000); // 72s — thirty seconds ahead of the song

	// Re-anchored on the same resume: the drawn position is the authoritative one, and only then creeps.
	const fresh = drawPosition({
		positionSec,
		playing: true,
		anchoredAtMs: pausedAtMs + pauseLengthMs,
		nowMs: pausedAtMs + pauseLengthMs
	});
	expect(fresh).toBe(positionSec);
});

test('the error is unbounded in the pause length, which is what makes it a defect and not drift', () => {
	const at = (pauseMs: number) =>
		drawPosition({ positionSec: 10, playing: true, anchoredAtMs: 0, nowMs: pauseMs }) - 10;
	expect(at(1_000)).toBe(1);
	expect(at(60_000)).toBe(60);
	// A TV left paused through a conversation and resumed is minutes, not a rounding error.
	expect(at(600_000)).toBe(600);
});
