// ENC-TVX-002 (D-48, TV-66, AR-48): the TV's rolling 10 s frame window and which extra goes first.
import { afterEach, expect, test } from 'bun:test';
import { FrameWindow, WINDOW_MS } from '$lib/tv/frame-guard';
import { anyOn, extraOn, nextOff, resetExtrasGuard, seeMap, turnOff } from '$lib/tv/extras-guard.svelte';

/** `n` frames of `ms` each, ending at `from + i * ms`. */
function feed(w: FrameWindow, n: number, ms: number, from = 0): number {
	let at = from;
	for (let i = 0; i < n; i++) w.add((at += ms), ms);
	return at;
}

test('a smooth 60 fps window says nothing; one frame over 50 ms says so at once, with the numbers', () => {
	const w = new FrameWindow();
	const at = feed(w, 700, 1000 / 60);
	expect(w.verdict()).toBeNull();
	w.add(at + 60, 60);
	expect(w.verdict()).toEqual({ reason: 'long-frames', medianFps: 60, longFrames: 1 });
});

test('a low median speaks only once the window holds its full 10 s', () => {
	const w = new FrameWindow();
	// 40 fps: 25 ms frames, under the long-frame mark.
	feed(w, 200, 25);
	expect(w.verdict()).toBeNull();
	feed(w, 200, 25, 200 * 25);
	expect(w.verdict()).toEqual({ reason: 'fps', medianFps: 40, longFrames: 0 });
});

test('the window rolls: a long frame older than 10 s no longer counts', () => {
	const w = new FrameWindow();
	w.add(60, 60);
	feed(w, Math.ceil(WINDOW_MS / (1000 / 60)) + 2, 1000 / 60, 60);
	expect(w.verdict()).toBeNull();
	w.clear();
	expect(w.verdict()).toBeNull();
});

afterEach(resetExtrasGuard);

test('the most recently enabled extra goes first; a turned-off one stays off until the box turns it on again', () => {
	seeMap({ 'dense-cheers': true, 'beat-visualizer': false });
	seeMap({ 'dense-cheers': true, 'beat-visualizer': true });
	const map = { 'dense-cheers': true, 'beat-visualizer': true };
	expect(nextOff(map)).toBe('beat-visualizer');
	turnOff('beat-visualizer');
	expect(extraOn(map, 'beat-visualizer')).toBe(false);
	expect(nextOff(map)).toBe('dense-cheers');
	turnOff('dense-cheers');
	expect(anyOn(map)).toBe(false);
	expect(nextOff(map)).toBeNull();
	// The server agrees (off for this screen), then the admin switches it on again: the screen tries it again.
	seeMap({ 'dense-cheers': true, 'beat-visualizer': false });
	seeMap({ 'dense-cheers': true, 'beat-visualizer': true });
	expect(extraOn(map, 'beat-visualizer')).toBe(true);
	expect(extraOn(map, 'dense-cheers')).toBe(false);
});
