// "Everyone's up" (proposal 41): the owner's alone, since it is the owner's turn to give (03 D-04: no host right).
// See docs/SERVER.md, the for-room op.

import { isWaiting, type QueueOp } from '../../contract';
import type { HubDeps } from './hub';
import { NOT_YOURS } from './on-deck-ops';
import { NOT_WAITING, refuse, unknownEntry, type Refusal } from './refusal';

export type ForRoomOp = Extract<QueueOp, { op: 'turn.for-room' }>;

export function forRoomOpRefusal(op: ForRoomOp, deps: HubDeps): Refusal | null {
	const target = deps.state.entries.find((e) => e.id === op.id);
	if (!target) return unknownEntry(op.id);
	// The turn's singer only: the room's host gets no extra right here (03 D-04, DL-OWN-05).
	if (target.singerId !== deps.actorSingerId) return NOT_YOURS;
	// Never the playing song: once it starts, the TV has already said who is up.
	if (!isWaiting(target)) return NOT_WAITING;
	// Rejected, never coerced: a truthy string read as `true` would desync the sender's optimistic copy.
	if (typeof op.on !== 'boolean') return refuse('bad_request', `invalid on: ${String(op.on)}`);
	return null;
}
