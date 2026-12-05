// A-19 Rooms: the host row's lock line.
import { expect, test } from 'bun:test';
import { lockLine } from '$lib/admin/rooms';

test('A-19: the lock line names the locks in the room control order, or everything, or nothing', () => {
	expect(lockLine({ locks: ['settings', 'skip'], all: false })).toBe('Skip, Settings locked');
	expect(lockLine({ locks: ['skip'], all: true })).toBe('Everything locked');
	expect(lockLine({ locks: [], all: false })).toBeUndefined();
});
