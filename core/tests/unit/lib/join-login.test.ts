// G-04: what a login answer means, and the D-32 plates.
import { expect, test } from 'bun:test';
import { fixtureLoginPlate, loginOutcome } from '$lib/client/join/login';

test('a login answer: in, wrong (401, one answer for name and password), locked, else an error', () => {
	expect(loginOutcome(200)).toBe('in');
	expect(loginOutcome(401)).toBe('wrong');
	expect(loginOutcome(429)).toBe('locked');
	expect(loginOutcome(400)).toBe('error');
	expect(loginOutcome(500)).toBe('error');
});

test('?state=login-error and login-locked set the plate; nothing else does', () => {
	const at = (q: string) => fixtureLoginPlate(new URL(`http://x/join/PINE42/login${q}`));
	expect(at('?at=arrive&state=returning,login-error')).toBe('wrong');
	expect(at('?state=returning&state=login-locked')).toBe('locked');
	expect(at('?at=arrive&state=returning')).toBeNull();
	expect(at('')).toBeNull();
});
