// The turn moment's line ops (D-37): I'm ready, step out of the line and back in. Each is the sender's own (03 §1.5),
// so no room control applies. See docs/SERVER.md, the turn moment.

import { inLine, isWaiting, type TurnMomentQueueOp } from '../../contract';
import { turnRight, turnRole } from './duet-op';
import type { HubDeps } from './hub';
import { notYours } from './on-deck-ops';
import { NOT_WAITING, refuse, unknownEntry, type Refusal } from './refusal';

/** `line.step-out` while the sender's song is on stage: End song is the way out of a song (D-37), and the reject says why. */
const STEP_OUT_ON_STAGE = refuse('forbidden', 'your song is on stage', { reason: 'on-stage' });
/** Step out with nothing in the line, or step in with nothing out: the client's button is stale. */
const NOTHING_TO_STEP = refuse('stale', 'nothing to step out or in');

export function turnMomentRefusal(op: TurnMomentQueueOp, deps: HubDeps): Refusal | null {
	const actor = deps.actorSingerId!;
	const entries = deps.state.entries;
	switch (op.op) {
		case 'turn.ready': {
			const target = entries.find((e) => e.id === op.id);
			if (!target) return unknownEntry(op.id);
			// The singer or the joined partner: the partner shares the turn (D-07's table).
			if (!turnRight('ready', turnRole(target, actor))) return notYours;
			// Rejected, never coerced, like `turn.for-room`.
			if (typeof op.ready !== 'boolean') return refuse('bad_request', `invalid ready: ${String(op.ready)}`);
			if (!isWaiting(target)) return NOT_WAITING;
			return null;
		}
		case 'line.step-out': {
			const mine = entries.filter((e) => e.singerId === actor);
			if (mine.some((e) => e.id === deps.state.playback.currentEntryId)) return STEP_OUT_ON_STAGE;
			return mine.some(inLine) ? null : NOTHING_TO_STEP;
		}
		case 'line.step-in': {
			// Any turn out comes back, even beside a song added since, which an add leaves in the line (#4727).
			return entries.some((e) => e.singerId === actor && isWaiting(e) && e.outAt) ? null : NOTHING_TO_STEP;
		}
	}
}
