// S-08 (01 §7.1): the dev fixture door's `?state=removed` tells `/removed` who took this phone out and the room's
// code, as a removal's own navigation does. Only a fixture build ever marks a request (dev/fixture-route.ts).

export interface RemovedBy {
	name: string;
	code: string;
}

type RemovedLocals = { fixtureRemoved?: RemovedBy };

export function markFixtureRemoved(locals: object, by: RemovedBy): void {
	(locals as RemovedLocals).fixtureRemoved = by;
}

export const fixtureRemoved = (locals: object): RemovedBy | null => (locals as RemovedLocals).fixtureRemoved ?? null;
