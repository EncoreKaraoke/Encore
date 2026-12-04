// ENC-DS-109 (02 C5, C-CODE-01): what the room code boxes accept and how a paste is normalised.
import { expect, test } from 'bun:test';
import { CODE_PATTERN, normaliseCode } from '$lib/client/join/code';

test('C-CODE-01: a pasted code, any case or spacing, or a whole join URL, becomes PINE42', () => {
	for (const pasted of ['PINE 42', 'pine42', ' Pine-42 ', 'http://encore.local/join/PINE42', '…/join/pine42'])
		expect(normaliseCode(pasted)).toBe('PINE42');
	expect(normaliseCode('PINE4242')).toBe('PINE42');
});

test('C-CODE-01: 4 letters then 2 digits; a letter after the letters run is refused', () => {
	const re = new RegExp(CODE_PATTERN);
	for (const ok of ['', 'P', 'pine', 'PINE4', 'PINE42']) expect(re.test(ok)).toBe(true);
	for (const no of ['PINE4X', 'PINEX', 'PINE423', '42PINE']) expect(re.test(no)).toBe(false);
});
