// The server drops a frame whose `entryId` is no longer the current entry, which is what stops a stale `ended`
// double-advancing and an outgoing song's late position frame overwriting the incoming singer's playhead. That guard is
// CONDITIONAL on the id being present, so it bites only while the TV stamps every frame. An id-less `ended` is
// ignored outright: it would skip whoever is current.

/** The minimal slice of the currently-playing entry this frame needs: its id, and the `headRev` of the `now` it is. */
export interface StampableEntry {
	id: string;
	headRev?: number;
}

/** The `tv:telemetry` wire frame (src/lib/contract events.ts). Kept in sync with that ClientEvent variant. */
export interface TelemetryFrame {
	type: 'tv:telemetry';
	positionSec: number;
	status: string;
	/** `undefined` when nothing is playing. The server ignores an id-less `ended`; an id-less position still applies. */
	entryId?: string;
	/** The playhead move the TV played under: a position sent before a seek reached it is dropped (#4207). */
	headRev?: number;
}

/** The status is passed through VERBATIM: the server derives `ended` from it at dispatch, not from a client flag. */
export function telemetryFrame(status: string, current: StampableEntry | null, positionSec = 0): TelemetryFrame {
	return {
		type: 'tv:telemetry',
		positionSec,
		status,
		entryId: current?.id ?? undefined,
		headRev: current?.headRev
	};
}
