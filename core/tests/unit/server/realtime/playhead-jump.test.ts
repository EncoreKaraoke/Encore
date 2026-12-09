// A song at 0 that no TV has reported yet carries each snapshot's own time: the TV's jump still sees a restart there
// (#4052), but the phones' drift does not re-anchor on every broadcast (the red ack-flush after #4220).
import { describe, expect, test } from 'bun:test';
import { drifted, jumped } from '$lib/server/realtime/playhead-jump';

const head = (positionSec: number, atSec: number) => ({
	turnId: 't1',
	state: 'playing',
	positionSec,
	positionAt: new Date(1_000_000 + atSec * 1000).toISOString()
});

describe('playhead-jump at 0', () => {
	test('the TV jumps back to 0, a phone does not drift on an unreported 0', () => {
		const [prev, next] = [head(0, 0), head(0, 3)];
		expect(jumped(prev, next)).toBe(true);
		expect(drifted(prev, next)).toBe(false);
	});

	test('away from 0 an unmoved playhead is neither', () => {
		const [prev, next] = [head(12, 0), head(12, 3)];
		expect(jumped(prev, next)).toBe(false);
		expect(drifted(prev, next)).toBe(false);
	});
});
