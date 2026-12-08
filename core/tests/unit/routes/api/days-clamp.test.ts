// guard: the `days` read-window enforces the LOWER bound, not just the upper one. `Math.floor(0.5)` is `0`, so
// without `Math.max(1, …)` a fractional value collapsed the window to zero length.
import { test, expect } from 'bun:test';
import { clampDays } from '$lib/contract';

const opts = { fallback: 7, max: 180 };

test('?days=0.5 clamps the window to at least 1, not 0', () => {
	expect(clampDays('0.5', opts)).toBe(1);
});

test('a garbage or missing days value falls back to the default', () => {
	expect(clampDays('abc', opts)).toBe(7);
	expect(clampDays(null, opts)).toBe(7);
});

test('a whole days value inside range is returned as-is, and the upper bound holds', () => {
	expect(clampDays('14', opts)).toBe(14);
	expect(clampDays('999', opts)).toBe(180);
});
