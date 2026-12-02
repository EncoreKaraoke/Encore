/**
 * The loop reschedules every animation frame (~60fps on a TV) but only DRAWS at ~30fps: the lyric ball has the stronger
 * claim on the frame budget. `last` is `null` before the first draw.
 */
export function frameDue(now: number, last: number | null, frameMs: number): boolean {
	return last === null || now - last >= frameMs;
}

/**
 * ANIMATE, versus draw a single still frame and stop. `reducedMotion` is a preference about MOVEMENT, not a request for
 * a blank stage, which is why the caller still draws one frame in both cases.
 */
export function shouldAnimate(playing: boolean, reducedMotion: boolean): boolean {
	return playing && !reducedMotion;
}
