// G-24 (01 §7.1): a fixture room whose phone has a turn (`?at=theo&state=youre-up`) keeps `/turn` open, though the
// real room behind it has none for this phone (AR-31's guard reads the real one). Only a fixture build ever marks a
// request (dev/fixture-route.ts).

type TurnLocals = { fixtureTurn?: boolean };

export function markFixtureTurn(locals: object): void {
	(locals as TurnLocals).fixtureTurn = true;
}

export const fixtureHasTurn = (locals: object | undefined): boolean =>
	!!(locals as TurnLocals | undefined)?.fixtureTurn;
