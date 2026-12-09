// WHERE THE PLAYHEAD IS, between broadcasts: the one rule every surface reads it by (#3810). `positionSec` arrives
// anchored at `positionAt` (core's clock), not per frame, so every surface showing elapsed time extrapolates from the
// last anchor: the phone's Now bar, Now card, song sheet, "singing, Ns left" and /turn, and the TV's stage, words and
// board clocks and its audio. They used to do that arithmetic in five copies with two rules, so during an intro or
// after a failed song the phone counted on while the TV held still.
//
// Pure, so it is testable without a clock or a DOM. Not under `tv/`: nothing about it is TV-specific.
//
// THE HELD CASE MUST NOT DEPEND ON A RUNNING CLOCK. A rAF- or interval-driven accumulator is the sole keeper of its
// own value, and a backgrounded tab throttles both, so the drawn position decays toward 0 and the reel snaps to line 0.
// Held is therefore `positionSec` EXACTLY; while running it extrapolates from the anchor, floored at the anchor, so a
// throttled tick only coarsens the sweep.

/** The states the playhead moves in. An intro (before Start, D-37), a pause and a failed song hold it. */
const RUNS: ReadonlySet<string> = new Set(['playing', 'instrumental']);

export const playheadRuns = (state: string): boolean => RUNS.has(state);

export interface PlayheadAnchor {
	state: string;
	/** Seconds into the song at `positionAt`. */
	positionSec: number;
	/** When `positionSec` was true, on core's clock (ISO). */
	positionAt: string;
	/** The song's length; 0 is unknown, and then nothing caps it. */
	durationSec: number;
}

// The last anchor's time, parsed once: a surface reads the clock many times a second against one anchor.
// shortcut: one entry, the room's one anchor; key it per anchor if surfaces ever read several at once.
let atIso = '';
let atMs = NaN;
const anchorMs = (iso: string): number => (iso === atIso ? atMs : ((atIso = iso), (atMs = Date.parse(iso))));

/** Seconds into the song at `clockMs` (core's clock): moving only while it plays, held otherwise, never behind the
 *  anchor nor past the song's end, and 0 with no song on stage. */
export function playheadSec(now: PlayheadAnchor | null | undefined, clockMs: number): number {
	if (!now) return 0;
	const ran = playheadRuns(now.state) ? Math.max(0, (clockMs - anchorMs(now.positionAt)) / 1000) : 0;
	return Math.min(Math.max(0, now.positionSec + ran), now.durationSec || Infinity);
}
