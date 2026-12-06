// "Tonight": the latest run of plays the room saw.
import { expect, test } from 'bun:test';
import { tonightPlays } from '$lib/server/nights/tonight';
import { NIGHT_GAP_MS } from '$lib/server/nights/repository';

const NOW = 1_700_000_000_000;
const MIN = 60_000;

test('tonight is the latest run of plays with no 6-hour gap, and there is none once that run is 6 hours old', () => {
	const plays = [
		{ entryId: 'old', at: NOW - NIGHT_GAP_MS - 2 * MIN },
		{ entryId: 'a', at: NOW - MIN },
		{ entryId: 'b', at: NOW }
	];
	expect(tonightPlays(plays, NOW).map((p) => p.entryId)).toEqual(['a', 'b']);
	expect(tonightPlays(plays, NOW + NIGHT_GAP_MS)).toEqual([]);
	expect(tonightPlays([], NOW)).toEqual([]);
});
