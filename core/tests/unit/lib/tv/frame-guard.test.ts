// ENC-TVX-002 (D-48, TV-66, AR-48): the TV's rolling 10 s frame window and which extra goes first.
import { afterEach, expect, test } from 'bun:test';
import { armed, FrameWindow, LONG_FRAMES, SETTLE_MS, WINDOW_MS } from '$lib/tv/frame-guard';
import {
	anyOn,
	blame,
	drawing,
	extraOn,
	nextOff,
	resetExtrasGuard,
	seeMap,
	turnOff
} from '$lib/tv/extras-guard.svelte';

/** `n` frames of `ms` each, ending at `from + i * ms`. */
function feed(w: FrameWindow, n: number, ms: number, from = 0): number {
	let at = from;
	for (let i = 0; i < n; i++) w.add((at += ms), ms);
	return at;
}

test('DL-OWN-17: 1 or 2 frames over 50 ms say nothing; the third says so at once, with the numbers', () => {
	const w = new FrameWindow();
	let at = feed(w, 700, 1000 / 60);
	expect(w.verdict()).toBeNull();
	for (const n of [1, 2]) {
		w.add((at += 60), 60);
		expect(w.verdict(), `${n} long`).toBeNull();
		at = feed(w, 30, 1000 / 60, at);
	}
	w.add(at + 60, 60);
	expect(w.verdict()).toEqual({ reason: 'long-frames', medianFps: 60, longFrames: LONG_FRAMES });
	expect(LONG_FRAMES).toBe(3);
});

test('the 2 s settle: long frames before it are not counted; past it they are', () => {
	const w = new FrameWindow();
	const take = armed(w);
	// The first frame arms it; 3 long frames inside its 2 s are skipped.
	expect([0, 60, 120, 180].map((at) => take(at, 60))).toEqual([false, false, false, false]);
	expect(w.verdict()).toBeNull();
	expect(take(SETTLE_MS - 1, 60)).toBe(false);
	expect([SETTLE_MS, SETTLE_MS + 60, SETTLE_MS + 120].map((at) => take(at, 60))).toEqual([true, true, true]);
	expect(w.verdict()).toMatchObject({ reason: 'long-frames', longFrames: 3 });
});

test('a low median speaks only once the window holds its full 10 s', () => {
	const w = new FrameWindow();
	// 40 fps: 25 ms frames, under the long-frame mark.
	feed(w, 200, 25);
	expect(w.verdict()).toBeNull();
	feed(w, 200, 25, 200 * 25);
	expect(w.verdict()).toEqual({ reason: 'fps', medianFps: 40, longFrames: 0 });
});

test('the window rolls: long frames older than 10 s no longer count', () => {
	const w = new FrameWindow();
	feed(w, 2, 60);
	const at = feed(w, Math.ceil(WINDOW_MS / (1000 / 60)) + 2, 1000 / 60, 120);
	w.add(at + 60, 60);
	expect(w.verdict()).toBeNull();
	w.clear();
	expect(w.verdict()).toBeNull();
});

afterEach(resetExtrasGuard);

test('the most recently enabled extra goes first; a turned-off one stays off until the box turns it on again', () => {
	seeMap({ 'music-video-bg': true, 'beat-visualizer': false });
	seeMap({ 'music-video-bg': true, 'beat-visualizer': true });
	const map = { 'music-video-bg': true, 'beat-visualizer': true };
	expect(nextOff(map)).toBe('beat-visualizer');
	turnOff('beat-visualizer');
	expect(extraOn(map, 'beat-visualizer')).toBe(false);
	expect(nextOff(map)).toBe('music-video-bg');
	turnOff('music-video-bg');
	expect(anyOn(map)).toBe(false);
	expect(nextOff(map)).toBeNull();
	// The server agrees (off for this screen), then the admin switches it on again: the screen tries it again.
	seeMap({ 'music-video-bg': true, 'beat-visualizer': false });
	seeMap({ 'music-video-bg': true, 'beat-visualizer': true });
	expect(extraOn(map, 'beat-visualizer')).toBe(true);
	expect(extraOn(map, 'music-video-bg')).toBe(false);
});

test('a burst extra (a flicker, a fade) is blamed only while it draws; a mounted one, drawing or not', () => {
	// glow-flicker on T-04: its ring flickered as the stage arrived, and the row change's slow frame comes later.
	const map = { 'music-video-bg': true, 'glow-flicker': true };
	seeMap({ 'music-video-bg': true, 'glow-flicker': false });
	seeMap(map);
	expect(nextOff(map)).toBe('music-video-bg');
	const stop = drawing('glow-flicker');
	expect(nextOff(map)).toBe('glow-flicker');
	stop();
	stop();
	expect(nextOff(map)).toBe('music-video-bg');
	// Alone and between bursts, nothing is to blame.
	expect(nextOff({ 'phase-crossfade': true })).toBeNull();
	const fading = drawing('phase-crossfade');
	expect(nextOff({ 'phase-crossfade': true })).toBe('phase-crossfade');
	fading();
	expect(nextOff({ 'phase-crossfade': true })).toBeNull();
});

test('blame: glow-flicker alone and idle gets nothing, and still nothing once a draw starts (the verdict was spent)', () => {
	const map = { 'glow-flicker': true };
	seeMap(map);
	const w = new FrameWindow();
	feed(w, LONG_FRAMES, 60);
	expect(blame(w, map)).toBeNull();
	const stop = drawing('glow-flicker');
	expect(blame(w, map)).toBeNull();
	stop();
});

test('blame: beat-visualizer on gets blamed, with the verdict, and the window clears', () => {
	const map = { 'beat-visualizer': true };
	seeMap(map);
	const w = new FrameWindow();
	feed(w, LONG_FRAMES, 60);
	expect(blame(w, map)).toEqual({
		key: 'beat-visualizer',
		verdict: { reason: 'long-frames', medianFps: expect.any(Number), longFrames: 3 }
	});
	expect(w.verdict()).toBeNull();
});
