// #5676 Skip a break, the phone's half (G-24 §3.3, H-05 §3): the break at the playhead, read off the turn's LyricDoc
// with the rule the TV and the server use (`lyric-gaps.ts`). The server never sends `instrumental` live. Pure.
import type { LyricLine } from '$lib/contract/state';
import type { PlaybackOp } from '$lib/contract/ops';
import {
	gapsOf,
	inGap,
	skipLanding,
	spansOf,
	SKIP_GAP_SEC,
	SKIP_SHOWN_SEC,
	type Gap,
	type Span
} from '$lib/lyric-gaps';

export type GapPart = 'intro' | 'solo' | 'outro';

export interface GapView {
	gap: Gap;
	part: GapPart;
	/** Whole seconds to the next line's start, or to the song's end in the outro. */
	left: number;
	/** Skip is offered: a gap of 12 s or more with more than 7 s of it left. */
	skippable: boolean;
}

/** The break the playhead `sec` is in, or null while a line is sung (or the doc has no times). `spans` are
 *  `spansOf(doc)`: the same line indices the server's `fromGap` counts. */
export function gapAt(spans: readonly Span[], durationSec: number, sec: number): GapView | null {
	const gap = gapsOf(spans, durationSec).find((g) => sec >= g.from && sec < g.to);
	if (!gap) return null;
	const part: GapPart = gap.next === 0 ? 'intro' : gap.next === spans.length ? 'outro' : 'solo';
	const skippable = gap.to - gap.from >= SKIP_GAP_SEC && inGap(gap, sec, SKIP_SHOWN_SEC);
	return { gap, part, left: Math.ceil(gap.to - sec), skippable };
}

/** You're up's lead-in (DL-OWN-22): the intro, from the song's start to `firstLineSec`, the first sung line's start. */
export const introGap = (firstLineSec: number, sec: number): GapView | null =>
	gapAt([{ start: firstLineSec, end: firstLineSec }], 0, sec);

/** The op a Skip sends: the outro ends the song (`play.skip`); the intro and a solo move it on (`play.seek`, whose
 *  landing the server picks; `toSec` is the phone's guess, without onsets). */
export function skipOpOf(turnId: string, v: GapView): PlaybackOp {
	return v.part === 'outro'
		? { op: 'play.skip', turnId, fromGap: v.gap.next }
		: { op: 'play.seek', turnId, toSec: skipLanding(v.gap), fromGap: v.gap.next };
}

/** The doc's lines as spans, for `gapAt`. */
export const spansOfLines = (lines: readonly LyricLine[]): Span[] => spansOf({ lines });
