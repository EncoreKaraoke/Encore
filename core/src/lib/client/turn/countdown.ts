// G-24 §7.2 (OPEN-Q6): You're up's "Starts by itself in n seconds". Kept per turn, so Back and Forward find the same
// count; a reload starts again from the room's `autoStartSec`. It holds while the phone is offline, hidden, or the
// duet partner isn't ready, and starts again from 3 once the connection is back (AR-25). At 0 it asks once.

/** AR-25: what's left after the connection comes back. */
export const AFTER_RECONNECT = 3;

export class TurnCountdown {
	left: number;
	/** Asked for its Start at 0, once. */
	fired = false;
	#wasHeldOffline = false;
	/** The server's `introUntil` last caught up to. */
	#until: string | undefined;

	constructor(seconds: number) {
		this.left = Math.max(0, seconds);
	}

	/** The connection changed. Back from a drop, the count is 3 at once, so the stale one never shows (AR-25). True
	 *  when it reset: the caller starts its second over, so the 3 lasts a whole second. */
	connection(offline: boolean): boolean {
		if (offline) this.#wasHeldOffline = true;
		else if (this.#wasHeldOffline) {
			this.#wasHeldOffline = false;
			this.left = AFTER_RECONNECT;
			return true;
		}
		return false;
	}

	/** #5139 (G-24 §1.3): the server starts the song at its `introUntil` whatever this phone saw, so a count that was
	 *  held (hidden, Back) never shows more than the server has left. Caught up straight to 0, `step` never returns
	 *  `due`, so this phone sends no Start: the server's `armIntro` starts the song at `introUntil` itself. */
	catchUp(serverLeftSec: number, until?: string): void {
		// §7.2 (DL-BLD-194): a later `introUntil` (the server counting again after the partner state) is followed up as
		// well, so the phone never sends Start before the server's own recount ends.
		const rearmed = until !== undefined && this.#until !== undefined && until !== this.#until;
		if (until !== undefined) this.#until = until;
		if (rearmed || serverLeftSec < this.left) this.left = Math.max(0, serverLeftSec);
	}

	/** One second has passed. True the one time it reaches 0 (the caller sends Start). */
	step(held: { offline: boolean; other: boolean }): boolean {
		if (held.offline) {
			this.#wasHeldOffline = true;
			return false;
		}
		if (this.#wasHeldOffline) {
			this.#wasHeldOffline = false;
			this.left = AFTER_RECONNECT;
			return false;
		}
		if (held.other || this.fired || this.left <= 0) return false;
		this.left -= 1;
		if (this.left > 0) return false;
		this.fired = true;
		return true;
	}
}

// shortcut: one small object per turn seen, kept for the page's life; prune it if a session ever sees hundreds.
const counts = new Map<string, TurnCountdown>();

/** The count for a turn, from `seconds` the first time; `null` when the room starts nothing by itself (0). */
export function countdownFor(turnId: string, seconds: number): TurnCountdown | null {
	if (seconds <= 0) return null;
	let c = counts.get(turnId);
	if (!c) counts.set(turnId, (c = new TurnCountdown(seconds)));
	return c;
}
