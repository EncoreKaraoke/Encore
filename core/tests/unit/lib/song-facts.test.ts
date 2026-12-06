// The TV's key words: ASCII, the shift only, silent at 0. (The phone's key and range block went with the old Queue
// tab's card.)
import { test, expect } from 'bun:test';
import { keyShiftLabel } from '$lib/song-facts';

test('keyShiftLabel is ASCII, names the shift and never the key, and is silent at 0', () => {
	expect(keyShiftLabel(0)).toBe(null);
	expect(keyShiftLabel(2)).toBe('Key +2');
	const down = keyShiftLabel(-2);
	expect(down).toBe('Key -2');
	// A real minus here would risk a tofu box mid-line.
	expect(down).not.toContain('−');
});
