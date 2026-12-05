// C-11 (01 §7.1): a page loaded with `?at=` shows the fixture room's people, whom the real room doesn't have, so
// `/room/people/[personId]` asks these whether a person is in. Only a fixture build ever marks a request
// (dev/fixture-route.ts).

type PeopleLocals = { fixturePeople?: ReadonlySet<string> };

export function markFixturePeople(locals: object, ids: Iterable<string>): void {
	(locals as PeopleLocals).fixturePeople = new Set(ids);
}

/** The fixture room's people, or undefined when the page is on the real room. */
export const fixturePeople = (locals: object | undefined): ReadonlySet<string> | undefined =>
	(locals as PeopleLocals | undefined)?.fixturePeople;
