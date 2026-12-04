// 03 D-39's party lifecycle on the wire: Start the party (H-03), End now and One more song then end (H-09), the Undo,
// and a cold /ended (S-07). Types and the inbound guards only. See docs/SERVER.md#end-the-night.
import type { PersonRef } from './roles';
import type { EndAfterState, EndedState, MeView, RecapTotals } from './state';

export type { EndAfterState, EndedState };

export type EndWhen = 'now' | 'after-next';
export interface EndNightNow {
	when: 'now';
	at: string;
	undoUntil: string;
	by: PersonRef;
}
export interface EndNightAfterNext {
	when: 'after-next';
	endAfter: EndAfterState;
}
export type EndNightResult = EndNightNow | EndNightAfterNext;

/** `POST /api/room/start`. */
export interface StartResult {
	startedAt: string;
}

/** `POST /api/room/night/end`: absent `when` is `'now'`. */
export interface EndNightRequest {
	when?: EndWhen;
}

/** `GET /api/room/ended`: the caller's most recent night, read from the night record, not the live room. */
export interface EndedView {
	nightId: string;
	at: string;
	by: PersonRef;
	/** Server-computed: a cold /ended has no MeView to compare against. */
	byMe: boolean;
	/** "Alex", for S-07's "Alex ended the night" (never a PersonRef lookup on a closed room). */
	byFirstName: string;
	/** Null once the window has passed. */
	undoUntil: string | null;
	/** D-17, from the night record. */
	recap: RecapTotals;
	/** This caller's own performances (D-17); [] when they did not sing. */
	tonight: MeView['tonight'];
	/** This device's person is kept (D-34), so S-07 can pick its primary button. */
	kept: boolean;
}

const isPlainObject = (b: unknown): b is Record<string, unknown> => !!b && typeof b === 'object' && !Array.isArray(b);

/** API-02: `{}` and nothing else. */
export function isEmptyRequest(body: unknown): body is Record<string, never> {
	return isPlainObject(body) && Object.keys(body).length === 0;
}

/** API-02: `{ when?: 'now' | 'after-next' }` and nothing else. */
export function isEndNightRequest(body: unknown): body is EndNightRequest {
	if (!isPlainObject(body)) return false;
	const keys = Object.keys(body);
	if (keys.some((k) => k !== 'when')) return false;
	return body.when === undefined || body.when === 'now' || body.when === 'after-next';
}
