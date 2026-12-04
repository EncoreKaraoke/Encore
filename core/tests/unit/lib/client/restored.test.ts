// S-08 (#2471): `/removed` counts an `/api/me` answer as the remover's Undo only when it is the removed singer.
import { test, expect } from 'bun:test';
import {
	REMOVED_KEY,
	RESTORE_WINDOW_MS,
	forgetRemoved,
	keepRemoved,
	removedWaiting,
	restoreCheck
} from '$lib/client/moment/restored';

const store = () => {
	const m = new Map<string, string>();
	return {
		getItem: (k: string) => m.get(k) ?? null,
		setItem: (k: string, v: string) => void m.set(k, v),
		removeItem: (k: string) => void m.delete(k),
		m
	};
};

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

test('a reload inside the window still knows who was removed; past it, or forgotten, nothing waits', () => {
	const s = store();
	const t0 = 1_000_000;
	expect(removedWaiting(s, t0)).toBeNull();
	keepRemoved(s, 'sam', t0);
	// The window runs from the removal, not from the reload.
	expect(removedWaiting(s, t0 + 3_000)).toEqual({ singerId: 'sam', until: t0 + RESTORE_WINDOW_MS });
	expect(removedWaiting(s, t0 + RESTORE_WINDOW_MS)).toBeNull();
	forgetRemoved(s);
	expect(s.m.has(REMOVED_KEY)).toBe(false);
	s.setItem(REMOVED_KEY, '{not json');
	expect(removedWaiting(s, t0)).toBeNull();
	expect(removedWaiting(null, t0)).toBeNull();
});

test('not joined, a failure or no answer: keep asking', () => {
	expect(restoreCheck(401, { singer: null }, 'sam')).toBe('not-yet');
	expect(restoreCheck(500, null, 'sam')).toBe('not-yet');
	expect(restoreCheck(null, null, 'sam')).toBe('not-yet');
});
