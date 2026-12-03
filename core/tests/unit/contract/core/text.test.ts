import { expect, test } from 'bun:test';
import { capText } from '$lib/contract';

test('capText keeps whole grapheme clusters within the UTF-16 budget (#1777)', () => {
	const family = ['\u{1F468}', '\u{1F469}', '\u{1F467}', '\u{1F466}'].join('\u{200D}');
	expect(capText('short', 32)).toBe('short');
	expect(capText('x'.repeat(40), 32)).toBe('x'.repeat(32));
	expect(capText('x'.repeat(31) + '\u{1F600}', 32)).toBe('x'.repeat(31));
	expect(capText('x'.repeat(30) + family, 32)).toBe('x'.repeat(30));
	expect(capText('x'.repeat(30) + '\u{1F1FA}\u{1F1F8}', 32)).toBe('x'.repeat(30));
	expect(capText('e\u{301}'.repeat(20), 5)).toBe('e\u{301}'.repeat(2));
	expect(capText('a' + '\u{301}'.repeat(100), 32)).toBe('');
});
