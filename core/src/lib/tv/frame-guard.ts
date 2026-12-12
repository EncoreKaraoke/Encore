// D-48 (TV-66, AR-48): the TV's own frame check while an extra is on. A rolling 10 s window of frame times, fed by
// the one rAF loop (`frame.ts`); median fps < 55, or 3 or more frames over 50 ms in the window, means an extra has to
// go. Pure, so it is unit-tested. See docs/FRONTEND.md#tv-extras.

/** D-48: the window, the floor and the long frame (OWN-3's budgets). */
export const WINDOW_MS = 10_000;
export const MIN_FPS = 55;
export const LONG_FRAME_MS = 50;
/** DL-OWN-17: a lone hitch (a GC, a decode, a font swap) is common on a healthy TV, so it takes this many. */
export const LONG_FRAMES = 3;
/** Frames this long after the guard arms (the page's load, a socket's return, an extra's module loading and mounting)
 *  are not the extra's frame cost, so they are not sampled. shortcut: not in D-48, which samples from the first frame;
 *  self-ruled in #2170's PR, since a first-load hitch would otherwise turn every extra off before it ever ran. */
export const SETTLE_MS = 2_000;

export interface FrameVerdict {
	reason: 'fps' | 'long-frames';
	medianFps: number;
	longFrames: number;
}

/** Frame times (ms) and when each ended, for the last `WINDOW_MS`. */
export class FrameWindow {
	#frames: { at: number; ms: number }[] = [];

	/** One frame of `ms` that ended at `at`, both on the loop's clock. */
	add(at: number, ms: number): void {
		this.#frames.push({ at, ms });
		while (this.#frames.length && at - this.#frames[0]!.at > WINDOW_MS) this.#frames.shift();
	}

	clear(): void {
		this.#frames = [];
	}

	/** Turn an extra off? The third long frame in the window says so at once (D-48, DL-OWN-17); a low median only once
	 *  the window holds its full 10 s, so a short burst can't speak for it. */
	verdict(): FrameVerdict | null {
		const f = this.#frames;
		if (!f.length) return null;
		const longFrames = f.filter((x) => x.ms > LONG_FRAME_MS).length;
		const medianFps = Math.round((1000 / median(f.map((x) => x.ms))) * 10) / 10;
		if (longFrames >= LONG_FRAMES) return { reason: 'long-frames', medianFps, longFrames };
		// Clock time, not sampled time: around a re-arm's skip (#3594) the window can be full on ~8 s of frames.
		const full = f.at(-1)!.at - f[0]!.at + f[0]!.ms >= WINDOW_MS;
		return full && medianFps < MIN_FPS ? { reason: 'fps', medianFps, longFrames } : null;
	}
}

/** The guard arming now: each frame from `SETTLE_MS` past its first goes into `w`, and says whether it did. */
export function armed(w: FrameWindow): (at: number, ms: number) => boolean {
	let from: number | null = null;
	return (at, ms) => {
		from ??= at;
		if (at - from < SETTLE_MS) return false;
		w.add(at, ms);
		return true;
	};
}

function median(xs: number[]): number {
	const s = [...xs].sort((a, b) => a - b);
	const mid = s.length >> 1;
	return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}
