// S-02 and S-04 (01 §7.1): the dev fixture door's `?state=error` makes a page's `load` fail, so the error page renders
// in its place, and `?state=loading` keeps a page's streamed lists on the way. Only a fixture build ever marks a
// request (dev/fixture-route.ts), so in every other build these are no-ops.
import { error } from '@sveltejs/kit';
import type { EndedView } from '$lib/contract/night';

type FaultLocals = { fixtureFault?: boolean; fixtureHold?: boolean; fixtureLate?: boolean };

/** How late `?state=late` brings a page's streamed lists: past the 300 ms skeleton gate, short of the 5 s slow line. */
const LATE_MS = 2_000;

export function markFixtureFault(locals: object): void {
	(locals as FaultLocals).fixtureFault = true;
}

export function failOnFixtureFault(locals: object): void {
	if ((locals as FaultLocals).fixtureFault) error(500, 'internal');
}

type WakingLocals = { fixtureWaking?: boolean };

/** S-09: `?state=waking` answers the client layouts as a box still starting (01 §7.1), until the state is cleared. */
export function markFixtureWaking(locals: object): void {
	(locals as WakingLocals).fixtureWaking = true;
}

/** Is the box still starting, for a client layout's `load`? shortcut: only the fixture says so today. The server
 *  boots its room synchronously before it answers anything (app.ts `ensureActive`), so it has no starting window to
 *  report; that changes when the boot does slow work first. */
export const roomStarting = (locals: object): boolean => !!(locals as WakingLocals).fixtureWaking;

/** `/ended`'s load: the night's view and this phone's first name. */
export interface EndedPage {
	ended: EndedView | null;
	meName: string | null;
}

type EndedLocals = { fixtureEnded?: EndedPage };

/** S-07: `?state=ended` (and its variants) loads a room whose night has ended, so AR-31 lets `/ended` render, and its
 *  load serves the fixture's night as a cold load would, with no socket needed. */
export function markFixtureEnded(locals: object, page: EndedPage): void {
	(locals as EndedLocals).fixtureEnded = page;
}

export const fixtureEnded = (locals: object): EndedPage | null => (locals as EndedLocals).fixtureEnded ?? null;

/** S-04: the served fixture room holds loads (`?state=loading`), on this request and every later one. */
export function markFixtureHold(locals: object): void {
	(locals as FaultLocals).fixtureHold = true;
}

/** Is this request in a fixture room that holds loads? A page that awaits its data (for its 404) asks first. */
export const fixtureHolds = (locals: object): boolean => !!(locals as FaultLocals).fixtureHold;

/** S-04-AT-08: this request's streamed lists come `LATE_MS` late (`?state=late`), so a cold load swaps its skeleton
 *  for them on the page. */
export function markFixtureLate(locals: object): void {
	(locals as FaultLocals).fixtureLate = true;
}

/** A page's streamed list: `load()` as usual, or, while a fixture room holds loads, a promise that never settles, so
 *  the page shows its skeleton and, after 5 s, the slow line (S-04 §5); `?state=late`, `load()` after `LATE_MS`. */
export function heldUnlessFixture<T>(locals: object, load: () => Promise<T>): Promise<T> {
	const l = locals as FaultLocals;
	if (l.fixtureHold) return new Promise<T>(() => {});
	return l.fixtureLate ? new Promise((r) => setTimeout(r, LATE_MS)).then(load) : load();
}

/** A list the phone reads itself (G-12, G-13, G-33, G-34): while a fixture room holds loads, its GET never answers, so
 *  the screen shows its skeleton (S-04 §5); null otherwise, and the route answers as usual. */
export const heldRead = (locals: object | undefined): Promise<Response> | null =>
	(locals as FaultLocals | undefined)?.fixtureHold ? new Promise<Response>(() => {}) : null;
