// H-10 §7: how a refused featured-crate put is said, for featuring and for its Undo alike (#5094 review).
import { expect, test } from 'bun:test';
import { refusalOf } from '$lib/client/crate/feature-refusal';

test('locked: the crates lock sheet (C-24)', () => {
	expect(refusalOf({ code: 'locked' })).toBe('locked');
});

test('not_found, or a 400 for a hidden crate: gone', () => {
	expect(refusalOf({ code: 'not_found' })).toBe('gone');
	expect(refusalOf({ code: 'bad_request', detail: { reason: 'hidden' } })).toBe('gone');
});

test('any other 400: needs 3 ready songs', () => {
	expect(refusalOf({ code: 'bad_request' })).toBe('needs3');
	expect(refusalOf({ code: 'bad_request', detail: { reason: 'too-few' } })).toBe('needs3');
});

test("anything else: Couldn't save", () => {
	expect(refusalOf({ code: 'network' })).toBe('failed');
	expect(refusalOf({ code: 'conflict', detail: { reason: 'hidden' } })).toBe('failed');
});
