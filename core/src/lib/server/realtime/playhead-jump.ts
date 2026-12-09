// The diffs leave the playhead's own ticks out (`room-diff.ts`, `tv-diff.ts`), but a seek or a restart moves the
// playhead and nothing else, so it would reach no new-wire screen until the next real change (a play). A `now` whose
// playhead is not where the one before it would be by now has jumped, and goes as a delta. Pure. Relative imports
// only: server.ts reaches this.

import { playheadRuns, playheadSec } from '../../playhead';
import { seekPlan } from '../../tv/playhead-sync';

type Head = { turnId: string; state: string; positionSec: number; positionAt: string };

/** A phone re-anchors on a playhead this far from where its last one would be (#3586): under the 0.5 s it may be off
 *  the TV, and over the ~0.25 s a snapshot's playhead lags the TV's last report. */
export const REANCHOR_SEC = 0.3;
/** A held (paused) playhead has no report lag: past this it moved (the TV's own word on where it stopped, #3586). */
export const HELD_SEC = 0.05;

const runs = (h: Head) => playheadRuns(h.state);

/** Where `prev` would be at `next.positionAt` (the phones' and TV's `playheadSec`, uncapped: a Head has no length),
 *  or null for another turn or a playhead no report moved (the TV gone or stalled), which is no seek and no drift.
 *  `atZero` keeps the exact 0 for the TV's jump: a restart writes it (playhead-sync's zero fixed point), and a room
 *  that heard no broadcast since its song began (a TV that came after the start) last saw 0 too, so a restart there
 *  is no jump without it and the TV never rewinds (#4052). Not for the phones' drift: a song at 0 no TV has reported
 *  yet carries each snapshot's own time, so every broadcast would re-anchor every phone at once. */
function projected(prev: Head | null, next: Head | null, atZero = false): number | null {
	if (!prev || !next || prev.turnId !== next.turnId) return null;
	if (prev.positionSec === next.positionSec && !(atZero && next.positionSec === 0)) return null;
	return playheadSec({ ...prev, durationSec: 0 }, Date.parse(next.positionAt));
}

/** The same turn's playhead moved other than by playing on: playhead-sync's jump rule. */
export function jumped(prev: Head | null, next: Head | null): boolean {
	const at = projected(prev, next, true);
	return at !== null && seekPlan(at, next!.positionSec);
}

/** The same turn's playhead is more than REANCHOR_SEC from where `prev` put it (HELD_SEC if it was held): a seek, the
 *  TV starting late or stalling, or where it really paused (#3586). A phone's diff re-anchors on it; a TV's keeps
 *  `jumped`, which is what moves its audio. */
export function drifted(prev: Head | null, next: Head | null): boolean {
	const at = projected(prev, next);
	if (at === null) return false;
	const off = runs(prev!) ? REANCHOR_SEC : HELD_SEC;
	return Math.abs(at - next!.positionSec) > off || seekPlan(at, next!.positionSec);
}
