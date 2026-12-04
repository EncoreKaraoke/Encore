// G-03 (01 §7.1): the dev fixture door's `?state=returning` stands in for a phone the join preview recognises, as Sam
// in slot 2, so Welcome back can be shown without a kept person's cookies. Only a fixture build ever marks a request
// (dev/fixture-route.ts); everywhere else `you` comes from the phone's own cookies (G-03-AT-09).
import type { Slot } from '$lib/contract';

type ReturningLocals = { fixtureReturning?: boolean };

export function markFixtureReturning(locals: object): void {
	(locals as ReturningLocals).fixtureReturning = true;
}

export const fixtureYou = (locals: object): { name: string; slot: Slot } | null =>
	(locals as ReturningLocals).fixtureReturning ? { name: 'Sam', slot: 2 } : null;
