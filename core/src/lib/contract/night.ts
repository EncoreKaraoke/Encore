// D-39 party lifecycle: Start the party (H-03), End now and One more song then end (H-09), and a cold /ended (S-07).
// See docs/SERVER.md#party-lifecycle.
import type { PersonRef } from './roles';
import type { MyPerformanceTonight, RecapTotals } from './state';

export type EndWhen = 'now' | 'after-next';

/** `RoomView.endAfter`: the turn the night ends after, who asked for it and when. */
export interface EndAfterState {
	turnId: string;
	by: PersonRef;
	at: string;
}

/** `RoomView.ended` and the `room.ended` frame, while End the night's Undo is open. `by` is required (R4C-15). */
export interface EndedState {
	at: string;
	undoUntil: string;
	by: PersonRef;
}

export interface EndNightNow extends EndedState {
	when: 'now';
}
export interface EndNightAfterNext {
	when: 'after-next';
	endAfter: EndAfterState;
}
/** `POST /api/room/night/end`'s answer. */
export type EndNightResult = EndNightNow | EndNightAfterNext;

/** `GET /api/room/ended`: the caller's latest night, read from the night record so it answers after a restart. */
export interface EndedView {
	nightId: string;
	at: string;
	by: PersonRef;
	/** Server-computed: a cold /ended has no MeView to compare against. */
	byMe: boolean;
	/** For S-07's "Alex ended the night"; never a PersonRef lookup on a closed room. */
	byFirstName: string;
	/** Null once the window has passed. */
	undoUntil: string | null;
	recap: RecapTotals;
	/** This caller's own performances that night; [] when they did not sing. */
	tonight: MyPerformanceTonight[];
	/** This device's person is kept (D-34), so S-07 can pick its primary button. */
	kept: boolean;
}
