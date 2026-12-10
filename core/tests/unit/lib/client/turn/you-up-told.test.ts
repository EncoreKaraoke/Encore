// #4628 tells a phone it's up again on each socket that opens in its intro; the tab acts on each turn once, so a page
// load in that intro stays where it is, while a tab that never heard it still goes to /turn.
import { expect, test } from 'bun:test';
import { firstTelling, YOU_UP_KEY } from '$lib/client/turn/you-up-told';

function store() {
	const m = new Map<string, string>();
	return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

test('a tab acts on a turn the first time it is told, and not on the next socket in the same intro', () => {
	const s = store();
	expect(firstTelling(s, 't1')).toBe(true);
	expect(s.m.get(YOU_UP_KEY)).toBe('t1');
	expect(firstTelling(s, 't1')).toBe(false);
	// The next turn is told afresh, and so is the first one's after it, since only the last telling is kept.
	expect(firstTelling(s, 't2')).toBe(true);
	expect(firstTelling(s, 't1')).toBe(true);
});

test('with no storage, or storage that refuses, every telling counts', () => {
	expect(firstTelling(null, 't1')).toBe(true);
	const refusing = {
		getItem: () => {
			throw new Error('SecurityError');
		},
		setItem: () => {}
	};
	expect(firstTelling(refusing, 't1')).toBe(true);
	expect(firstTelling(refusing, 't1')).toBe(true);
});
