// ENC-NGTV-001 (tv.md §4 Header states): T-06's band, the socket and the room become the header's live states.
import { describe, expect, test } from 'bun:test';
import type { PersonView } from '$lib/party/types';
import { liveStates } from '$lib/tv/header/live';
import { stateOf } from '$lib/tv/header/header';

const sam = { id: 'p-sam', firstName: 'Sam', slot: 2 } as PersonView;
const base = { band: null, offline: false, retryAt: null, now: 10_000, lastCall: false, left: 0 };

describe('liveStates', () => {
	test('nothing live: no state', () => {
		expect(liveStates(base)).toEqual([]);
	});
	test('offline counts whole seconds to the next try, never below 0', () => {
		expect(liveStates({ ...base, offline: true, retryAt: 17_200 })).toEqual([{ kind: 'offline', retryInSec: 8 }]);
		expect(liveStates({ ...base, offline: true, retryAt: 9_000 })).toEqual([{ kind: 'offline', retryInSec: 0 }]);
	});
	test("T-06's bands: failed is Couldn't play with the name, paused and skipped keep who", () => {
		expect(liveStates({ ...base, band: { kind: 'failed', by: sam } })).toEqual([{ kind: 'couldnt-play', name: 'Sam' }]);
		expect(liveStates({ ...base, band: { kind: 'paused', by: sam } })).toEqual([{ kind: 'paused', by: sam }]);
		expect(liveStates({ ...base, band: { kind: 'skipped' } })).toEqual([{ kind: 'skipped', by: undefined }]);
	});
	test('the back band is not a header state', () => {
		expect(liveStates({ ...base, band: { kind: 'back' } })).toEqual([]);
	});
	test('last call carries the songs left; with everything live, Reconnecting wins', () => {
		const all = liveStates({
			...base,
			offline: true,
			retryAt: 12_000,
			band: { kind: 'failed' },
			lastCall: true,
			left: 3
		});
		expect(all).toContainEqual({ kind: 'last-call', left: 3 });
		expect(stateOf(all, 'between')).toEqual({ kind: 'offline', retryInSec: 2 });
	});
});
