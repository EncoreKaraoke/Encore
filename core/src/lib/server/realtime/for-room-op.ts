// "Everyone's up" (proposal 41): owner or host, never another guest, since it is the owner's turn to give. The host
// is verified at this frame (`actorIsHost`). See docs/SERVER.md, the for-room op.

import type { QueueOp } from '../../contract';
import type { HubDeps } from './hub';

export type ForRoomOp = Extract<QueueOp, { op: 'for-room' }>;

export function forRoomOpRefusal(op: ForRoomOp, deps: HubDeps): string | null {
	const target = deps.state.entries.find((e) => e.id === op.id);
	if (!target) return `unknown entry: ${op.id}`;
	// The owner short-circuits BEFORE the host check, so a host's own song never depends on the host session.
	if (target.singerId !== deps.actorSingerId && !deps.actorIsHost?.())
		return 'only the singer or the host can change this';
	// Never the playing song: once it starts, the TV has already said who is up.
	if (target.status !== 'queued') return 'that song is not waiting';
	// Rejected, never coerced: a truthy string read as `true` would desync the sender's optimistic copy.
	if (typeof op.on !== 'boolean') return `invalid on: ${String(op.on)}`;
	return null;
}
