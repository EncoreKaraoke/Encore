// AT-SET-31 (ENC-NGSET-013): ↑ ↓ in the split's list move between its rows and controls and stop at the ends.
import { expect, test } from 'bun:test';
import { NARROW, stepIn } from '$lib/components/enc/settings/settings-split';

const stops = ['last-call', 'fewer', 'more', 'screens', 'crates'];

test('AT-SET-31: down and up move one stop, held at the first and the last', () => {
	expect(stepIn(stops, 'fewer', 1)).toBe('more');
	expect(stepIn(stops, 'screens', -1)).toBe('more');
	expect(stepIn(stops, 'crates', 1)).toBe('crates');
	expect(stepIn(stops, 'last-call', -1)).toBe('last-call');
});

test('AT-SET-31: focus outside the list moves nothing', () => {
	expect(stepIn(stops, 'band', 1)).toBeNull();
	expect(stepIn(stops, null, -1)).toBeNull();
	expect(stepIn([], 'x', 1)).toBeNull();
});

test('the one-pane fallback starts under 64em (settings.md §1)', () => {
	expect(NARROW).toBe('(width < 64em)');
});
