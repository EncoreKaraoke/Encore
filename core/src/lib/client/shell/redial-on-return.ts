// #3809: a phone coming back to the front always redials, since its httpOnly session cookie may have changed while it
// was hidden. A redial drops the open socket, and an op sent on it fails with it: so with the socket online and an op
// in flight, the redial waits for that op's ack or reject (#4628, the reconnect review's nit 1). The offline queue's
// replayed command counts as in flight (`OpQueue.sending`), so a replay waiting on its answer holds the redial too.

export interface ReturnRedial {
	/** The page shows again: the guard is asked at once; the redial now, or after the ops in flight. */
	cameBack(): void;
	/** After each frame the ops queue read: the last op in flight may be answered now. */
	afterFrame(): void;
	/** The socket dropped: its own redial is on its way, and the ops in flight are settled by the drop. */
	dropped(): void;
}

export function returnRedial(o: {
	online: () => boolean;
	sending: () => boolean;
	recheck: () => void;
	redial: () => void;
}): ReturnRedial {
	// shortcut: a held redial waits on the server answering every op (ack or reject). A replayed command left unanswered
	// redials by itself after 20 s (#4827); a live op it never answers on a live socket holds it until the socket drops.
	// Add a cap on the hold if that ever shows up.
	let held = false;
	return {
		cameBack() {
			o.recheck();
			held = o.online() && o.sending();
			if (!held) o.redial();
		},
		afterFrame() {
			if (!held || o.sending()) return;
			held = false;
			o.redial();
		},
		dropped() {
			held = false;
		}
	};
}
