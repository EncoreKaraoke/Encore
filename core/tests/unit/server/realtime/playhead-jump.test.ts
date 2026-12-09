// A song at 0 that no TV has reported yet carries each snapshot's own time: neither the TV's jump nor the phones'
// drift moves on it (the red ack-flush after #4220). A restart there goes by its headRev (tv-diff.test.ts, #4052).
import { describe, expect, test } from 'bun:test';
import { drifted, jumped } from '$lib/server/realtime/playhead-jump';

const head = (positionSec: number, atSec: number) => ({
	turnId: 't1',
	state: 'playing',
	positionSec,
	positionAt: new Date(1_000_000 + atSec * 1000).toISOString()
});

describe('playhead-jump at 0', () => {
	test('an unreported 0 is neither a jump for the TV nor a drift for a phone', () => {
		const [prev, next] = [head(0, 0), head(0, 3)];
		expect(jumped(prev, next)).toBe(false);
		expect(drifted(prev, next)).toBe(false);
	});

	test('away from 0 an unmoved playhead is neither', () => {
		const [prev, next] = [head(12, 0), head(12, 3)];
		expect(jumped(prev, next)).toBe(false);
		expect(drifted(prev, next)).toBe(false);
	});
});
