// D-25 in the fixture moments: each placed turn's minutes to start, as the prototype's moment draws them.
import { describe, expect, test } from 'bun:test';
import { readMoment } from '$lib/server/dev/fixtures';

const etas = (at: Parameters<typeof readMoment>[0]) =>
	readMoment(at).turns.map((t) => [t.singer.singerId, t.place, t.etaMin]);

describe('fixture moments fill etaMin', () => {
	test("at Theo's, Sam is 3rd, about 10 min (the prototype's Now bar)", () => {
		expect(etas('theo')).toEqual([
			['jo', 1, 2],
			['priya', 2, 6],
			['sam', 3, 10],
			['kai', 4, 14]
		]);
	});

	test('with nothing on stage, the next turn is still at least 1 min away', () => {
		expect(etas('late')).toEqual([['sam', 1, 1]]);
	});
});
