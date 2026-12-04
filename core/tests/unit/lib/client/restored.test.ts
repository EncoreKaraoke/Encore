// S-08 (#2471): `/removed` counts an `/api/me` answer as the remover's Undo only when it is the removed singer.
import { test, expect } from 'bun:test';
import { restoreCheck } from '$lib/client/moment/restored';

const me = (id: string) => ({ singer: { id, displayName: 'Sam' } });

test('the removed singer back in the room is the Undo', () => {
	expect(restoreCheck(200, me('sam'), 'sam')).toBe('restored');
});

test('a rejoin as someone else on this phone (another tab, Join again) is not', () => {
	expect(restoreCheck(200, me('sam-2'), 'sam')).toBe('someone-else');
});

test('with no removed id to compare, a joined answer is never taken for the Undo', () => {
	expect(restoreCheck(200, me('sam'), undefined)).toBe('someone-else');
	expect(restoreCheck(200, null, 'sam')).toBe('someone-else');
});

test('not joined, a failure or no answer: keep asking', () => {
	expect(restoreCheck(401, { singer: null }, 'sam')).toBe('not-yet');
	expect(restoreCheck(500, null, 'sam')).toBe('not-yet');
	expect(restoreCheck(null, null, 'sam')).toBe('not-yet');
});
