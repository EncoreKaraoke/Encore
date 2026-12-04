// "Everyone's up" (proposal 41): the owner's alone, since it is the owner's turn to give (03 D-04: no host right).
// See docs/SERVER.md, the for-room op.

import type { QueueOp } from '../../contract';
import type { HubDeps } from './hub';

export type ForRoomOp = Extract<QueueOp, { op: 'for-room' }>;

export function forRoomOpRefusal(op: ForRoomOp, deps: HubDeps): string | null {
	const target = deps.state.entries.find((e) => e.id === op.id);
	if (!target) return `unknown entry: ${op.id}`;
	// The turn's singer only: the room's host gets no extra right here (03 D-04, DL-OWN-05).
	if (target.singerId !== deps.actorSingerId) return 'only the singer can change this';
	// Never the playing song: once it starts, the TV has already said who is up.
	if (target.status !== 'queued') return 'that song is not waiting';
	// Rejected, never coerced: a truthy string read as `true` would desync the sender's optimistic copy.
	if (typeof op.on !== 'boolean') return `invalid on: ${String(op.on)}`;
	return null;
}
