// "Surprise song" (#1463): the singer's own call, never the host's or another guest's, since what is hidden is their
// pick. See docs/SERVER.md, "Surprise song".

import { isWaiting, type QueueOp } from '../../contract';
import type { HubDeps } from './hub';
import { NOT_YOURS } from './on-deck-ops';

export type SurpriseOp = Extract<QueueOp, { op: 'turn.surprise' }>;

export function surpriseOpRefusal(op: SurpriseOp, deps: HubDeps): string | null {
	const target = deps.state.entries.find((e) => e.id === op.id);
	if (!target) return `unknown entry: ${op.id}`;
	if (target.singerId !== deps.actorSingerId) return NOT_YOURS;
	if (!isWaiting(target)) return 'that song is not waiting';
	if (typeof op.on !== 'boolean') return `invalid on: ${String(op.on)}`;
	return null;
}
