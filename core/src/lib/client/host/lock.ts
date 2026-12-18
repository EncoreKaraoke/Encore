// C-24 (D-02, D-40): who locked a room control, and which control a refused op was. The lock itself is always the
// server's `party.me.capabilities` (AR-12); these only name it. Pure, so unit-tested.
import { controlOf, type HostState, type RoomControl, type RoomOp } from '$lib/contract';
import type { LockView, PersonView } from '$lib/party/types';
import { opensInMin } from '$lib/client/drawer/controls';

/** The host as a lock names them, with a quiet phone's minutes until the locks lift (at least 1). */
export function lockViewOf(
	host: Pick<HostState, 'by' | 'away'> | null,
	personView: (singerId: string) => PersonView | null,
	nowMs: number
): LockView | null {
	const by = host && personView(host.by.singerId);
	if (!by) return null;
	const min = opensInMin(host.away, nowMs);
	return min === null ? { by } : { by, away: { opensInMin: min } };
}

/** The room control a `locked` reject was about, for C-24's sheet: the server's own rule (contract/controls.ts).
 *  `onStage`: the turn playing now, since removing it ends the song and so is a skip. */
export function controlOfOp(op: RoomOp, onStage: string | null = null): RoomControl | null {
	const gap = op.op === 'play.seek' && op.fromGap !== undefined;
	return controlOf(op.op, { gap, onStage: op.op === 'line.remove' && op.turnId === onStage });
}
