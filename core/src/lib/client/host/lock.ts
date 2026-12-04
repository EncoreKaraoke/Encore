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
 *  sheet. */
export function controlOfOp(op: RoomOp): RoomControl | null {
	switch (op.op) {
		case 'play.skip':
			return 'skip';
		case 'play.pause':
		case 'play.resume':
		case 'play.restart':
		case 'play.seek':
			return 'playback';
		// `line.remove` of someone else's *playing* entry is gated on `skip` on the server (hub.ts `ends`); no phone UI
		// sends that, so it reads as the line here.
		case 'line.move':
		case 'line.remove':
		case 'line.play-next':
		case 'line.swap':
		case 'line.undo':
			return 'line';
		default:
			return null;
	}
}
