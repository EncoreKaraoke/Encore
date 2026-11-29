import { expect, test } from 'bun:test';
import { KEYBOARD_MIN_PX, keyboardUp } from '$lib/keyboard';

test('a keyboard takes a fifth of the height, or 150 px on a short screen; a URL bar folding away does not', () => {
	// 390x844: a phone keyboard leaves ~500 px; Safari's toolbar collapsing gives back ~60.
	expect(keyboardUp(500, 844)).toBe(true);
	expect(keyboardUp(784, 844)).toBe(false);
	expect(keyboardUp(844, 844)).toBe(false);
	// 320x568: 20% is 114 px, so the 150 px floor decides.
	expect(keyboardUp(568 - KEYBOARD_MIN_PX, 568)).toBe(true);
	expect(keyboardUp(568 - 120, 568)).toBe(false);
});
