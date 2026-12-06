// The diffs leave the playhead's own ticks out (`room-diff.ts`, `tv-diff.ts`), but a seek or a restart moves the
// playhead and nothing else, so it would reach no new-wire screen until the next real change (a play). A `now` whose
// playhead is not where the one before it would be by now has jumped, and goes as a delta. Pure. Relative imports
// only: server.ts reaches this.

import { seekPlan } from '../../tv/playhead-sync';

type Head = { turnId: string; state: string; positionSec: number; positionAt: string };

/** The same turn's playhead moved other than by playing on: playhead-sync's jump rule against where `prev` would be at
 *  `next.positionAt` (running only while it played). */
export function jumped(prev: Head | null, next: Head | null): boolean {
	if (!prev || !next || prev.turnId !== next.turnId) return false;
	// A playhead no report moved (the TV gone or stalled) is not a seek.
	if (prev.positionSec === next.positionSec) return false;
	const runs = prev.state === 'playing' || prev.state === 'instrumental';
	const ran = runs ? Math.max(0, (Date.parse(next.positionAt) - Date.parse(prev.positionAt)) / 1000) : 0;
	return seekPlan(prev.positionSec + ran, next.positionSec);
}
