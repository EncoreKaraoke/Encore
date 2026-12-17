// D-38 (01 §4.1, AR-39): the one rule for "a room notice → a toast on the phone whose turn it touched". The server
// sends every notice to the room; each phone runs this on it, so the owner (both singers of a duet) and nobody else
// gets one toast, without Undo: only the actor holds the token.
import type { RoomNotice } from '$lib/contract/socket';

export type OwnerToast = 'removedYours' | 'skippedYours' | 'skippedGap';

export function ownerToastOf(n: RoomNotice, myTurnIds: ReadonlySet<string>, meSingerId: string): OwnerToast | null {
	// Your own action already toasted on your phone.
	if (n.by.singerId === meSingerId) return null;
	if (!n.turnId || !myTurnIds.has(n.turnId)) return null;
	if (n.key === 'notice.line' && n.what === 'remove') return 'removedYours';
	if (n.key === 'notice.skip') return 'skippedYours';
	// #5676: someone skipped a break of your song ("Jo skipped the solo").
	if (n.key === 'notice.skipGap') return 'skippedGap';
	// Move, Play next, pause, play and restart: the pill already says the new place.
	return null;
}
