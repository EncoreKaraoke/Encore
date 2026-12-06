import { expect, test } from 'bun:test';
import { NOW_SINGING, UP_NEXT, onDeckHeldNote } from '$lib/phrasing/turn-phrasing';

// The old TV's and the old /queue's surfaces that read these are gone (ENC-TVC-090, #3194); the TV's words are
// en-tv.ts's.
test('the turn labels are spelled once, in turn-phrasing', () => {
	expect(NOW_SINGING).toBe('Now singing');
	expect(UP_NEXT).toBe('Up next');
});

test('the On deck hold names the turn`s singer, and "You" for my own song', () => {
	expect(onDeckHeldNote('Theo', 'Ana')).toBe('Theo’s on deck. Ana goes right after.');
	expect(onDeckHeldNote('Theo', null)).toBe('Theo’s on deck. You go right after.');
});
