// S-02 (01 §7.1): the dev fixture door's `?state=error` makes a page's `load` fail, so the error page renders in its
// place. Only a fixture build ever marks a request (dev/fixture-route.ts).
import { error } from '@sveltejs/kit';

type FaultLocals = { fixtureFault?: boolean };

export function markFixtureFault(locals: object): void {
	(locals as FaultLocals).fixtureFault = true;
}

export function failOnFixtureFault(locals: object): void {
	if ((locals as FaultLocals).fixtureFault) error(500, 'internal');
}
