// C-24 (D-02, D-40): who locked a room control, and which control a refused op was. The lock itself is always the
// server's `party.me.capabilities` (AR-12); these only name it. Pure, so unit-tested.
import type { HostState, RoomControl, RoomOp } from '$lib/contract';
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

/** The room control a `locked` reject was about (the server's op gates, `lib/server/realtime/hub.ts`), for C-24's
 *  sheet. `onStage`: the turn playing now, since removing it ends the song and so is gated on `skip` (hub.ts `ends`). */
export function controlOfOp(op: RoomOp, onStage: string | null = null): RoomControl | null {
	switch (op.op) {
		case 'play.skip':
			return 'skip';
		case 'play.seek':
			// #5676: a break skip is a skip; a plain seek (Restart's Undo) is the transport.
			return op.fromGap !== undefined ? 'skip' : 'playback';
		case 'play.pause':
		case 'play.resume':
		case 'play.restart':
			return 'playback';
		case 'line.remove':
			return op.turnId === onStage ? 'skip' : 'line';
		case 'line.move':
		case 'line.play-next':
		case 'line.swap':
		case 'line.undo':
			return 'line';
		default:
			return null;
	}
}
