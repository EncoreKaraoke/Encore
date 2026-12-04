// The turn moment's line ops (D-37): I'm ready, step out of the line and back in. Each is the sender's own (03 §1.5),
// so no room control applies. See docs/SERVER.md, the turn moment.

import { inLine, isWaiting, type TurnMomentQueueOp } from '../../contract';
import { turnRight, turnRole } from './duet-op';
import type { HubDeps } from './hub';
import { NOT_YOURS } from './on-deck-ops';

/** `line.step-out` while the sender's song is on stage: End song is the way out of a song (D-37). */
export const STEP_OUT_ON_STAGE = 'your song is on stage';
/** Step out with nothing in the line, or step in with nothing out (or a turn still in): the client's button is stale. */
export const NOTHING_TO_STEP = 'nothing to step out or in';

export function turnMomentRefusal(op: TurnMomentQueueOp, deps: HubDeps): string | null {
	const actor = deps.actorSingerId!;
	const entries = deps.state.entries;
	switch (op.op) {
		case 'turn.ready': {
			const target = entries.find((e) => e.id === op.id);
			if (!target) return `unknown entry: ${op.id}`;
			// The singer or the joined partner: the partner shares the turn (D-07's table).
			if (!turnRight('ready', turnRole(target, actor))) return NOT_YOURS;
			// Rejected, never coerced, like `turn.for-room`.
			if (typeof op.ready !== 'boolean') return `invalid ready: ${String(op.ready)}`;
			if (!isWaiting(target)) return 'that song is not waiting';
			return null;
		}
		case 'line.step-out': {
			const mine = entries.filter((e) => e.singerId === actor);
			if (mine.some((e) => e.id === deps.state.playback.currentEntryId)) return STEP_OUT_ON_STAGE;
			return mine.some(inLine) ? null : NOTHING_TO_STEP;
		}
		case 'line.step-in': {
			const mine = entries.filter((e) => e.singerId === actor && isWaiting(e));
			return mine.some((e) => e.outAt) && !mine.some(inLine) ? null : NOTHING_TO_STEP;
		}
	}
}
