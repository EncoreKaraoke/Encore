import { expect, it } from 'bun:test';
import { driftChip } from '$lib/screens';

it('driftChip says how far a quiet copy runs from the TV, and nothing for the TV or an unknown drift', () => {
	expect(driftChip({ isTv: true, driftMs: null })).toBeNull();
	expect(driftChip({ isTv: false, driftMs: null })).toBeNull();
	expect(driftChip({ isTv: false, driftMs: -12.4 })).toBe('12 ms behind');
	expect(driftChip({ isTv: false, driftMs: 30 })).toBe('30 ms ahead');
	expect(driftChip({ isTv: false, driftMs: 0.2 })).toBe('in step');
});
