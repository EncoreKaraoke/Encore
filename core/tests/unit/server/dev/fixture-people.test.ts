// C-10 Only you (#5413, DL-BLD-156): `?state=people-empty` is a real empty room, not Theo's night with the others cut.
import { expect, test } from 'bun:test';
import { buildFixture } from '$lib/server/dev/fixtures';

test('people-empty: only me here, nobody on stage, and only my turns wait', () => {
	const s = buildFixture({ at: 'theo', states: ['people-empty'], overrides: {} }, 0).snapshot;
	const me = s.me!.singerId;
	expect(s.people.map((p) => p.singerId)).toEqual([me]);
	expect(s.now).toBeNull();
	expect(s.turns.length).toBeGreaterThan(0);
	expect(s.turns.every((x) => x.singer.singerId === me)).toBe(true);
});
