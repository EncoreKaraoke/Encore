// The night phase on the phone (01 AR-40): `<html data-phase>` follows `party.room.phase` (EncShell), and the
// singer's own phone keeps its song's phase until the song ends. The fade is CSS (design/phase.css).
import type { Phase } from '$lib/contract/state';

/** The phase to show next: the room's, unless this phone's singer is mid-song and already shows one. */
export function nextShownPhase(shown: Phase | null, room: Phase, singing: boolean): Phase {
	return singing && shown ? shown : room;
}
