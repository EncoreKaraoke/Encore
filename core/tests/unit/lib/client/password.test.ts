import { expect, test } from 'bun:test';
import { passwordProblem, refusalOf, usernameOf } from '$lib/client/you/password';

// ENC-YOU-132 (G-32 §5, §7): the client's checks, and where the server's refusals show.

test('G-32 §5: under 8 is too short, before the two are compared; then they must match', () => {
	expect(passwordProblem('abc', 'abc')).toBe('short');
	expect(passwordProblem('abc', 'xyz')).toBe('short');
	expect(passwordProblem('abcdefgh', 'abcdefgx')).toBe('match');
	expect(passwordProblem('abcdefgh', 'abcdefgh')).toBeNull();
	// Characters, not UTF-16 units: 8 emoji are 8.
	expect(passwordProblem('🎤'.repeat(7), '🎤'.repeat(7))).toBe('short');
	expect(passwordProblem('🎤'.repeat(8), '🎤'.repeat(8))).toBeNull();
});

test('G-32 §5: a username is 3-24 letters, numbers or _, lower-cased and trimmed as the server keeps it', () => {
	expect(usernameOf('ab')).toBeNull();
	expect(usernameOf(' Sam_42 ')).toBe('sam_42');
	expect(usernameOf('sam b')).toBeNull();
	expect(usernameOf('a'.repeat(24))).toBe('a'.repeat(24));
	expect(usernameOf('a'.repeat(25))).toBeNull();
});

test('G-32 §5: taken and a wrong current password show by their field; too many tries on the plate', () => {
	expect(refusalOf('duplicate')).toBe('taken');
	expect(refusalOf('bad_login')).toBe('wrongPassword');
	expect(refusalOf('rate_limited')).toBe('rateLimited');
	expect(refusalOf('bad_request')).toBe('couldntSave');
	expect(refusalOf('network')).toBe('couldntSave');
});
