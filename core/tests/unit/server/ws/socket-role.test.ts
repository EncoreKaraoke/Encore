// #4664: a /ws upgrade's `?role=`. None is a phone, as before; an unknown one is refused, never read as a phone.
import { expect, test } from 'bun:test';
import { socketRole } from '$lib/server/ws/socket-data';

test('the four roles core serves are themselves, and no role is a phone', () => {
	for (const r of ['phone', 'tv', 'admin', 'worker'] as const) expect(socketRole(r)).toBe(r);
	expect(socketRole(null)).toBe('phone');
});

test('any other role is refused', () => {
	for (const r of ['', 'Phone', 'board', 'tv ', 'x'.repeat(1000)]) expect(socketRole(r)).toBeNull();
});
