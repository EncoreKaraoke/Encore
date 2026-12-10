import { expect, test } from 'bun:test';
import { aloneHere } from '$lib/client/host/take-host';

test('#5279: Take host skips its confirm only with no host and nobody here but me', () => {
	const me = { singerId: 'sam' };
	expect(aloneHere(false, [me], 'sam')).toBe(true);
	expect(aloneHere(false, [], 'sam')).toBe(true);
	expect(aloneHere(false, [me, { singerId: 'ruth' }], 'sam')).toBe(false);
	expect(aloneHere(true, [me], 'sam')).toBe(false);
	expect(aloneHere(false, [me], null)).toBe(false);
});
